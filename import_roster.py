#!/usr/bin/env python3
"""엑셀의 '11월' 시트 하우스명단(H열, J열)을 data/roster.json 으로 뽑는다. 표준 라이브러리만 사용."""
import json
import pathlib
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

M = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
SHEET = "11월"


def read_roster(path):
    z = zipfile.ZipFile(path)
    strings = [
        "".join(t.text or "" for t in si.iter(M + "t"))
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall(M + "si")
    ]
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    for sheet in ET.fromstring(z.read("xl/workbook.xml")).iter(M + "sheet"):
        if re.sub(r"\s", "", sheet.get("name")) == SHEET:
            target = rels[sheet.get(R + "id")].lstrip("/")
            break
    else:
        sys.exit(f"'{SHEET}' 시트를 찾을 수 없습니다")
    if not target.startswith("xl/"):
        target = "xl/" + target

    names = []
    for cell in ET.fromstring(z.read(target)).iter(M + "c"):
        ref = re.fullmatch(r"([HJ])(\d+)", cell.get("r"))
        value = cell.find(M + "v")
        if not ref or not 2 <= int(ref[2]) <= 31 or cell.get("t") != "s" or value is None:
            continue
        name = strings[int(value.text)].strip()
        if name and name not in names:
            names.append(name)
    return names


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("사용법: python3 import_roster.py 어등산휴무양식.xlsx")
    roster = read_roster(sys.argv[1])
    out = pathlib.Path(__file__).parent / "data" / "roster.json"
    if out.exists():
        sys.exit(f"{out} 이 이미 있습니다. 직접 고친 내용을 덮어쓰지 않으려고 중단합니다.")
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(roster, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(roster)}명 저장: {out}")
