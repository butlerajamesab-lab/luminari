"""Read plain `pg_dump --schema-only` files as named objects and compare them."""
import re

header = re.compile(r"^-- Name: (.*); Type: (.*); Schema: (.*); Owner: ?(.*)$")


def read_objects(path):
    """Map (type, schema, name) -> SQL text, in the order pg_dump wrote them."""
    objects, key, lines = {}, None, []

    def keep():
        if key is None:
            return
        text = "\n".join(line for line in lines if not line.startswith("\\")).strip("-\n ")
        objects[key] = f"{objects[key]}\n{text}" if key in objects else text

    with open(path, encoding="utf-8") as handle:
        for line in handle.read().split("\n"):
            match = header.match(line)
            if match:
                keep()
                key, lines = (match[2], match[3], match[1]), []
            else:
                lines.append(line)
    keep()
    return objects


def one_array_form(text):
    """Postgres prints one varchar-list check in two ways, depending on whether it
    was first written or reloaded. Turn the reloaded form into the first one."""
    item = r"\('[^']*'::character varying\)::text"

    def rewrite(match):
        items = re.findall(r"'[^']*'::character varying", match[0])
        return f"((ARRAY[{', '.join(items)}])::text[])"

    return re.sub(rf"\(ARRAY\[{item}(?:, {item})*\]\)", rewrite, text)


def comparable(key, text):
    """Drop session settings and blank lines. Grant order carries no meaning."""
    text = one_array_form(text)
    lines = [
        line for line in text.split("\n")
        if line.strip() not in ("", "--", "-- PostgreSQL database dump complete")
        and not re.match(r"SET default_|SELECT pg_catalog", line)
    ]
    return "\n".join(sorted(lines) if key[0] == "ACL" else lines)


def compare(live, built):
    """Names only in live, only in built, and in both with different text."""
    return (
        [key for key in live if key not in built],
        [key for key in built if key not in live],
        [key for key in live if key in built and comparable(key, live[key]) != comparable(key, built[key])],
    )


def table_of(key):
    """The table a table-owned object (policy, constraint, trigger, ...) sits on."""
    return key[1], key[2].split(" ")[0]
