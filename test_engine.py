"""Run python test_engine.py after starting the server once (to build the engine)."""
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

binary = Path(".engine") / ("engine.exe" if os.name=="nt" else "engine")

class EngineTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.graph = Path(self.directory.name)/"graph.txt"
        self.graph.write_text("5 6\n0 1 2\n0 1 1\n1 2 1\n0 2 4\n2 3 1\n3 0 3\n")

    def run_query(self, mode, src=0, dest=2, edge=1, extra=""):
        command=f"{mode} {src} {dest} {edge} 0 2 0.5 8 36 "+(extra or "0")
        output=subprocess.check_output([str(binary),str(self.graph)],input=command,text=True)
        return json.loads(output)

    def test_routes(self):
        for s in range(5):
            for t in range(5):
                data=self.run_query("compare",s,t)
                self.assertEqual(data["baseline"]["cost"],data["alternative"]["cost"])
        self.assertEqual(self.run_query("compare")["baseline"]["path"],[1,2])
        self.assertEqual(self.run_query("compare",4,0)["baseline"]["cost"],-1)

    def test_scenarios(self):
        closed=self.run_query("close")
        self.assertEqual(closed["alternative"]["cost"],3)
        self.assertEqual(closed["after"],[4,2,2])
        self.assertEqual(self.run_query("build")["alternative"]["path"],[6])
        self.assertEqual(self.run_query("traffic")["alternative"]["path"],[0,2])
        self.assertEqual(self.run_query("compare")["baseline"]["cost"],2)

    def test_access_and_importance(self):
        self.assertEqual(self.run_query("access",extra="2 2 3"),[2,1,0,0,-1])
        scores=self.run_query("importance",extra="5")
        self.assertEqual(scores[0],0)
        self.assertGreater(scores[1],0)
        self.assertEqual(scores,self.run_query("importance",extra="5"))
        # Two equal parallel edges share a shortest path equally.
        self.graph.write_text("2 2\n0 1 1\n0 1 1\n")
        self.assertEqual(self.run_query("importance",extra="2"),[.5,.5])

if __name__=="__main__": unittest.main()
