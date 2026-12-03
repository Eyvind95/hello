import base64
import concurrent.futures
import os
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import galarchive_mcp_v009 as g

def ident():
    return str(uuid.uuid4())

# A real 1x1 PNG fixture; no private content.
PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/nU0AAAAASUVORK5CYII="

class LiveTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.env = patch.dict(os.environ, {"GALARCHIVE_ROOT": self.tmp.name})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.owner, self.gen = "test-predecessor", ident()
        self.g = g.begin_live_generation(self.owner, self.gen)
        self.assertTrue(self.g["readback"])

    def args(self, **overrides):
        return dict(predecessor_id=self.owner, generation_id=self.gen, turn_id=ident(),
                    previous_sha256=None, player_text="exact user\n\U0001f600",
                    assistant_text="exact reply\n**format**") | overrides

    def test_sequence_retry_and_conflict(self):
        a = self.args()
        first = g.append_live_turn(**a)
        self.assertTrue(first["readback"])
        self.assertEqual(first["sequence"], 1)
        self.assertEqual(first["replyState"], "prepared-not-delivery-verified")
        self.assertTrue(g.append_live_turn(**a)["idempotent"])
        self.assertEqual(g.get_live_checkpoint(self.owner,self.gen)["lastTurnSha256"], first["sha256"])
        with self.assertRaises(ValueError):
            g.append_live_turn(**(a | {"assistant_text":"different"}))
        with self.assertRaises(ValueError):
            g.append_live_turn(**self.args())
        b = self.args(previous_sha256=first["sha256"], previous_reply_text="interrupted reply")
        second = g.append_live_turn(**b)
        row = g.parse((Path(self.tmp.name)/second["path"]).read_text(encoding="utf-8"))
        self.assertFalse(row["previousReplyObservation"]["matchesPrepared"])
        self.assertEqual(row["request"]["previousReplyText"], "interrupted reply")
        self.assertFalse(row["canonical"])
        self.assertFalse(row["importable"])
        self.assertEqual(g.get_live_checkpoint(self.owner,self.gen)["count"], 2)
        self.assertEqual(g.digest((Path(self.tmp.name)/first["path"]).read_bytes()),first["sha256"])

    def test_owner_branch_and_registration(self):
        self.assertTrue(g.begin_live_generation(self.owner,self.gen)["idempotent"])
        with self.assertRaises(ValueError):
            g.begin_live_generation("other",self.gen)
        with self.assertRaises(ValueError):
            g.append_live_turn(**self.args(predecessor_id="other"))
        first = g.append_live_turn(**self.args())
        child = ident()
        g.begin_live_generation(self.owner,child,parent_generation_id=self.gen,parent_turn_sha256=first["sha256"])
        self.assertEqual(g.get_live_checkpoint(self.owner,child)["count"],0)
        with self.assertRaises(ValueError):
            g.begin_live_generation("other",ident(),parent_generation_id=self.gen,parent_turn_sha256=first["sha256"])
        with self.assertRaises(ValueError):
            g.begin_live_generation(self.owner,ident(),parent_generation_id=self.gen,parent_turn_sha256="0"*64)
        with self.assertRaises(ValueError):
            g.begin_live_generation("../bad",ident())

    def test_images_exact_and_pending(self):
        img = g.save_live_image(self.owner,self.gen,"image/png",PNG)
        self.assertEqual((Path(self.tmp.name)/img["path"]).read_bytes(),base64.b64decode(PNG))
        self.assertTrue(g.save_live_image(self.owner,self.gen,"image/png",PNG)["idempotent"])
        saved = {k:img[k] for k in ("status","sha256","mimeType","bytes")} | {"role":"user","ordinal":0}
        pending = {"role":"user","ordinal":1,"status":"pending","reason":"original bytes inaccessible"}
        with self.assertRaises(ValueError):
            g.append_live_turn(**self.args(attachments=[saved | {"sha256":"0"*64}]))
        result = g.append_live_turn(**self.args(attachments=[saved,pending]))
        self.assertEqual(result["pendingAttachments"],1)
        self.assertNotIn(PNG,(Path(self.tmp.name)/result["path"]).read_text(encoding="utf-8"))
        with self.assertRaises(ValueError):
            g.save_live_image(self.owner,self.gen,"image/jpeg",PNG)
        with self.assertRaises(ValueError):
            g.save_live_image(self.owner,self.gen,"image/png",inbox_name="../secret.png")
        with self.assertRaises(ValueError):
            g.save_live_image(self.owner,self.gen,"image/png","not base64!")
        other = ident()
        g.begin_live_generation("other",other)
        with self.assertRaises(ValueError):
            g.append_live_turn(**self.args(predecessor_id="other",generation_id=other,attachments=[saved]))

    def test_documents_and_pending(self):
        raw = b"hello\r\nexact\x00"
        encoded = base64.b64encode(raw).decode("ascii")
        saved = g.save_live_file(self.owner,self.gen,"original.txt","text/plain",encoded)
        self.assertEqual((Path(self.tmp.name)/saved["path"]).read_bytes(),raw)
        self.assertTrue(g.save_live_file(self.owner,self.gen,"original.txt","text/plain",encoded)["idempotent"])
        ref = {k:saved[k] for k in ("status","sha256","bytes","mimeType","fileName")} | {"role":"user","ordinal":0}
        pending = {"role":"user","ordinal":1,"status":"pending","reason":"no exact bytes","fileName":"report.pdf","mimeType":"application/pdf"}
        inbox = g.safe_live_dir("predecessors",self.owner,self.gen,"inbox")
        pdf = b"%PDF-1.4\nsynthetic bytes"
        (inbox/"report.pdf").write_bytes(pdf)
        p = g.save_live_file(self.owner,self.gen,"report.pdf","application/pdf",inbox_name="report.pdf")
        self.assertEqual((Path(self.tmp.name)/p["path"]).read_bytes(),pdf)
        pdfref = {k:p[k] for k in ("status","sha256","bytes","mimeType","fileName")} | {"role":"assistant","ordinal":0}
        for bad in [ref | {"bytes":len(raw)+1},ref | {"fileName":"../bad.txt"},ref | {"sha256":"0"*64},ref | {"custom":True}]:
            with self.assertRaises(ValueError):
                g.append_live_turn(**self.args(attachments=[bad]))
        with self.assertRaises(ValueError):
            g.save_live_file(self.owner,self.gen,"bad.txt",inbox_name="../secret.txt")
        self.assertEqual(g.get_live_checkpoint(self.owner,self.gen)["count"],0)
        args=self.args(attachments=[ref,pending,pdfref])
        result=g.append_live_turn(**args)
        self.assertEqual(result["pendingAttachments"],1)
        self.assertTrue(g.append_live_turn(**args)["idempotent"])
        self.assertEqual(g.parse((Path(self.tmp.name)/result["path"]).read_text(encoding="utf-8"))["request"]["attachments"],[ref,pending,pdfref])
        self.assertTrue(g.begin_live_generation("12345678-1234-4123-8123-123456789abc",ident())["readback"])

    def test_historical_position_preserves_chain(self):
        a = g.append_live_turn(**self.args(player_text="actual second"))
        b = g.append_live_turn(**self.args(previous_sha256=a["sha256"],player_text="actual third"))
        h = {"reason":"recovered original first", "beforeTurnSha256":a["sha256"], "afterTurnSha256":None}
        args = self.args(previous_sha256=b["sha256"],player_text="actual first",historical_position=h)
        for bad in [h | {"beforeTurnSha256":"0"*64},h | {"beforeTurnSha256":None},h | {"afterTurnSha256":a["sha256"]}]:
            with self.assertRaises(ValueError):
                g.append_live_turn(**(args | {"historical_position":bad}))
        c = g.append_live_turn(**args)
        self.assertEqual(c["sequence"],3)
        row = g.parse((Path(self.tmp.name)/c["path"]).read_text(encoding="utf-8"))
        self.assertEqual(row["request"]["historicalPosition"],h)
        self.assertEqual(row["previousSha256"],b["sha256"])
        self.assertTrue(g.append_live_turn(**args)["idempotent"])
        with self.assertRaises(ValueError):
            g.append_live_turn(**(args | {"historical_position":h | {"reason":"changed"}}))
        self.assertEqual(g.digest((Path(self.tmp.name)/a["path"]).read_bytes()),a["sha256"])
        self.assertEqual(g.get_live_checkpoint(self.owner,self.gen)["nextSequence"],4)

    def test_classification_exact_and_retry(self):
        cycle = ident()
        tag = {"category":"quizLogs","story":False,"cycleId":cycle}
        args = self.args(classification=tag)
        for bad in [tag | {"category":"unknown"}, tag | {"story":1}, tag | {"cycleId":"guess"},
                    tag | {"category":"archive-only"}, tag | {"extra":True},
                    {"category":"unclassified","story":True,"cycleId":None}]:
            with self.assertRaises(ValueError):
                g.append_live_turn(**(args | {"classification":bad}))
        self.assertEqual(g.get_live_checkpoint(self.owner,self.gen)["count"],0)
        first = g.append_live_turn(**args)
        raw = (Path(self.tmp.name)/first["path"]).read_bytes()
        self.assertEqual(g.parse(raw.decode("utf-8"))["request"]["classification"],tag)
        self.assertTrue(g.append_live_turn(**args)["idempotent"])
        with self.assertRaises(ValueError):
            g.append_live_turn(**(args | {"classification":tag | {"category":"casinoLogs"}}))
        second = g.append_live_turn(**self.args(previous_sha256=first["sha256"]))
        self.assertNotIn("classification",g.parse((Path(self.tmp.name)/second["path"]).read_text(encoding="utf-8"))["request"])
        self.assertEqual(g.digest((Path(self.tmp.name)/first["path"]).read_bytes()),first["sha256"])

    def test_clock_and_concurrent_same_checkpoint(self):
        self.assertTrue(g.get_live_checkpoint(self.owner,self.gen)["serverTime"].endswith("+08:00"))
        with self.assertRaises(ValueError):
            g.append_live_turn(**self.args(player_observed_at="2026-11-28T20:00:00"))
        def worker(i):
            try:
                return g.append_live_turn(**self.args(player_text=str(i)))
            except ValueError:
                return None
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(worker,range(8)))
        self.assertEqual(sum(x is not None for x in results),1)
        self.assertEqual(g.get_live_checkpoint(self.owner,self.gen)["count"],1)
        self.assertEqual(list(Path(self.tmp.name).rglob(".live-*.tmp")),[])

    def test_publication_failure_does_not_leave_final_file(self):
        with patch.object(g.os,"rename" if os.name=="nt" else "link",side_effect=OSError("synthetic publication failure")):
            with self.assertRaises(OSError):
                g.append_live_turn(**self.args())
        self.assertEqual(g.get_live_checkpoint(self.owner,self.gen)["count"],0)
        self.assertEqual(list(Path(self.tmp.name).rglob(".live-*.tmp")),[])

if __name__=="__main__":
    unittest.main()

class ClassificationSupplementTests(LiveTests):
    def test_batch_supplement_and_correction(self):
        first = g.append_live_turn(**self.args())
        second = g.append_live_turn(**self.args(previous_sha256=first["sha256"]))
        originals = [(Path(self.tmp.name)/x["path"]).read_bytes() for x in (first,second)]
        tag = {"category":"quizLogs","story":False,"cycleId":None}
        entries = [{"sequence":i+1,"turnSha256":x["sha256"],"previousRevisionSha256":None,"classification":tag,"reason":"reviewed"} for i,x in enumerate((first,second))]
        bid=ident()
        args=dict(predecessor_id=self.owner,generation_id=self.gen,batch_id=bid,previous_batch_sha256=None,entries=entries)
        with self.assertRaises(ValueError):
            g.save_live_classifications(**(args|{"entries":[entries[0],entries[1]|{"turnSha256":"a"*64}]}))
        self.assertEqual(g.list_live_classifications(self.owner,self.gen)["batchCount"],0)
        a=g.save_live_classifications(**args)
        self.assertTrue(g.save_live_classifications(**args)["idempotent"])
        with self.assertRaises(ValueError):
            g.save_live_classifications(**(args|{"batch_id":ident()}))
        page=g.list_live_classifications(self.owner,self.gen,limit=1)
        self.assertEqual(page["nextSequence"],2)
        self.assertEqual(page["entries"][0]["revisionSha256"],a["sha256"])
        fix=entries[0]|{"previousRevisionSha256":a["sha256"],"classification":tag|{"category":"casinoLogs"},"reason":"corrected"}
        b=g.save_live_classifications(**(args|{"batch_id":ident(),"previous_batch_sha256":a["sha256"],"entries":[fix]}))
        current=g.list_live_classifications(self.owner,self.gen)
        self.assertEqual(current["entries"][0]["classification"]["category"],"casinoLogs")
        self.assertEqual(current["entries"][1]["revisionSha256"],a["sha256"])
        self.assertEqual(current["lastBatchSha256"],b["sha256"])
        self.assertEqual(g.get_live_checkpoint(self.owner,self.gen)["lastTurnSha256"],second["sha256"])
        self.assertEqual(originals,[(Path(self.tmp.name)/x["path"]).read_bytes() for x in (first,second)])
