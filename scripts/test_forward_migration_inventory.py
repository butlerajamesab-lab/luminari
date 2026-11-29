import hashlib
import tempfile
import unittest
from pathlib import Path
from forward_migration_inventory import read_forward, valid_migration_timestamp

class ForwardInventoryTest(unittest.TestCase):
    def test_calendar_timestamp_boundaries(self):
        for valid in ("20261129235959", "20261201000000", "20280229000000"):
            with self.subTest(version=valid):
                self.assertTrue(valid_migration_timestamp(valid))
        for invalid in (
            "20261129240000", "20261129300000", "20261129205299",
            "20261129236000", "20260229000000", "20261131000000",
            "20261301000000", "20260001000000", "20261100000000",
            "2026112900000", "２０２６１１２９００００００",
        ):
            with self.subTest(version=invalid):
                self.assertFalse(valid_migration_timestamp(invalid))

    def test_invalid_forward_is_rejected_even_with_matching_bytes_and_name(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / "supabase/migrations").mkdir(parents=True)
            (root / "supabase/verification").mkdir(parents=True)
            path = root / "supabase/verification/forward_migration_candidates.tsv"
            header = "version\tfilename\tpinned_git_blob\n"
            body = b"select 1;\n"
            blob = hashlib.sha1(f"blob {len(body)}\0".encode() + body).hexdigest()
            # Keep historically malformed identities in the frozen baseline;
            # they must not cause validation of a new, valid forward file to fail.
            baseline = {"20261110300000", "20261128205556"}
            held = {"20261110290000"}
            for version in ("20261129240000", "20261129205299", "20261131000000", "20270229000000", "20261129235959"):
                name = version + "_test.sql"
                (root / "supabase/migrations" / name).write_bytes(body)
                path.write_text(header + f"{version}\t{name}\t{blob}\n")
                if version == "20261129235959":
                    self.assertEqual(read_forward(root, baseline, held), {version: (name, blob)})
                else:
                    with self.assertRaisesRegex(SystemExit, "invalid or duplicate forward migration identity"):
                        read_forward(root, baseline, held)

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
