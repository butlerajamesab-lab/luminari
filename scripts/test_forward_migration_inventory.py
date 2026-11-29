import hashlib
import tempfile
import unittest
from pathlib import Path
from forward_migration_inventory import read_forward

class ForwardInventoryTest(unittest.TestCase):
    def test_pinned_forward_and_fail_closed_cases(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            (root/"supabase/migrations").mkdir(parents=True)
            (root/"supabase/verification").mkdir()
            path=root/"supabase/verification/forward_migration_candidates.tsv"
            version="20261129011000"
            name=version+"_test.sql"
            body=b"select 1;\n"
            file=root/"supabase/migrations"/name
            file.write_bytes(body)
            blob=hashlib.sha1(f"blob {len(body)}\0".encode()+body).hexdigest()
            header="version\tfilename\tpinned_git_blob\n"
            row=f"{version}\t{name}\t{blob}\n"
            baseline={"20261128205556"}
            path.write_text(header+row)
            self.assertEqual(read_forward(root,baseline,set()),{version:(name,blob)})
            for bad in (header+row+row,header+row.replace(blob,"0"*40),header+row.replace(name,"../"+name)):
                path.write_text(bad)
                with self.assertRaises(SystemExit): read_forward(root,baseline,set())
            path.write_text(header+row)
            with self.assertRaises(SystemExit): read_forward(root,baseline,{version})
            with self.assertRaises(SystemExit): read_forward(root,{version},set())
            file.write_bytes(b"select 2;\n")
            with self.assertRaises(SystemExit): read_forward(root,baseline,set())
            file.unlink()
            with self.assertRaises(SystemExit): read_forward(root,baseline,set())

if __name__=="__main__":
    unittest.main()
