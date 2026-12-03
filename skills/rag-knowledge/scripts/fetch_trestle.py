# Saves Trestle's public Property field definitions as a source document for the index.
import html
import re
from pathlib import Path
from urllib.request import urlopen

URL = "https://api.cotality.com/trestle/Documentation/MetaData/Resource/Property"
OUTPUT = Path(__file__).resolve().parents[1] / "sources/trestle_property_fields.md"


# Each table row is: field name, type, size, definition
def parse_fields(page: str) -> list[str]:
    fields = []
    for row in re.findall(r"<tr.*?</tr>", page, re.S):
        cells = [" ".join(html.unescape(re.sub(r"<[^>]+>", " ", cell)).split())
                 for cell in re.findall(r"<td.*?>(.*?)</td>", row, re.S)]
        if len(cells) == 4 and cells[3]:
            fields.append(f"{cells[0]} ({cells[1]}): {cells[3]}")
    return fields


if __name__ == "__main__":
    with urlopen(URL, timeout=60) as response:
        fields = parse_fields(response.read().decode("utf-8"))
    if not fields:
        raise SystemExit("No fields found. The Trestle page layout may have changed.")
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text("Trestle Property field definitions (RESO standard)\n\n" + "\n".join(fields) + "\n")
    print(f"Saved {len(fields)} fields to {OUTPUT}")
