from app.services.doc_fields import classify, extract, template_check
from app.services.doc_match import across_documents, against_profile, compare_names

AADHAAR_FRONT = """भारत सरकार
Government of India
गुरप्रीत सिंह
Gurpreet Singh
जन्म तिथि / DOB: 14/03/1 986
पुरुष / MALE
2341 2341 2346
मेरा आधार, मेरी पहचान"""

# OCR read the table column by column and turned S/O into 5/0.
PASSBOOK = """STATE BANK OF INDIA
Branch: Khanna IFSC: SBIN0001234
| Account No.
| 30123456789
GURPREET SINGH |
5/0 HARJIT SINGH |
| Name
| Father/Husband"""

PAN = """आयकर विभाग INCOME TAX DEPARTMENT
भारत सरकार GOVT. OF INDIA
Permanent Account Number Card
ABCPS1234K
Name: GURPREET SINGH
Father's Name: HARBHAJAN SINGH
Date of Birth: 14/03/1986"""


def test_aadhaar_front_matches_its_template():
    fields = extract(AADHAAR_FRONT)
    assert classify(AADHAAR_FRONT) == "aadhaar"
    assert template_check("aadhaar", fields)["matched"]
    assert fields["aadhaar"] == "XXXX XXXX 2346"  # masked, never the full number
    assert (fields["name"], fields["birth"], fields["gender"]) == ("Gurpreet Singh", "1986-03-14", "Male")


def test_passbook_read_column_by_column():
    fields = extract(PASSBOOK)
    assert classify(PASSBOOK) == "bank"
    assert template_check("bank", fields)["matched"]
    assert fields["name"] == "GURPREET SINGH" and fields["father"] == "HARJIT SINGH"
    assert fields["account"].endswith("6789") and "30123456789" not in str(fields)


def test_missing_details_fail_the_template():
    text = "Government of India\n2341 2341 2346\nMALE"
    result = template_check(classify(text), extract(text))
    assert not result["matched"] and "name" in result["missing"]


def test_profile_checks():
    checks = {c["field"]: c["status"] for c in against_profile(extract(AADHAAR_FRONT), {"name": "गुरप्रीत सिंह", "age": "40", "gender": "Female"})}
    assert checks["name"] == "match"      # Devanagari profile name vs Latin card name
    assert checks["gender"] == "mismatch"
    assert checks["age"] in ("match", "mismatch")  # depends on today's date; present either way


def test_father_mismatch_across_documents():
    checks = across_documents(extract(PASSBOOK), [{"doc_type": "pan", "fields": extract(PAN)}])
    status = {c["field"]: c["status"] for c in checks}
    assert status == {"name": "match", "father": "mismatch"}


def test_name_matching_rules():
    assert compare_names("Mohd Irfan", "Mohammad Irfan") == "match"
    assert compare_names("Lakshmi", "Laxmi") == "match"
    assert compare_names("Harbhajan Sin", "HARBHAJAN SINGH") == "match"   # OCR cut the word
    assert compare_names("Gurpreet", "Gurpreet Singh") == "partial"
    assert compare_names("Sita", "Gita") == "mismatch"
    assert compare_names("HARJIT SINGH", "HARBHAJAN SINGH") == "mismatch"


def test_masked_aadhaar_is_accepted():
    text = AADHAAR_FRONT.replace("2341 2341 2346", "XXXX XXXX 2346")
    fields = extract(text)
    assert classify(text) == "aadhaar"
    assert fields["aadhaar"] == "XXXX XXXX 2346"
    assert template_check("aadhaar", fields)["matched"]


def test_cards_printed_side_by_side_are_read_separately():
    from PIL import Image, ImageDraw
    from app.services.doc_check import _blocks
    page = Image.new("L", (1240, 1754), 255)  # A4 at 150 dpi
    d = ImageDraw.Draw(page)
    for x in (90, 680):  # two cards, front and back
        d.rectangle((x, 150, x + 500, 470), outline=0, width=3)
        for y in range(190, 440, 40):
            d.rectangle((x + 30, y, x + 400, y + 12), fill=0)
    blocks = _blocks(page)
    assert len(blocks) == 2 and all(b.width < 700 for b in blocks)
    assert _blocks(Image.new("L", (800, 500), 255)) == []


def test_pan_date_on_the_line_below_its_label():
    text = "नाम / Name\n\nGURPREET SINGH\nजन्म की ante / Date of Birth\n\n14/03/1986\n"
    assert extract(text)["birth"] == "1986-03-14"


def test_pan_number_alone_identifies_a_pan_card():
    # A small, soft photo: the headings are garbled but the PAN number is clear.
    garbled = "हा रणਅਨ ਖਲ 60# ਗਾ बे कक ABCPS1234K anu are ਘਾਲ Cnet TA 2૯#૭"
    assert classify(garbled) == "pan"
    assert classify("ref ABCDE1234F") == "unknown"  # 4th letter isn't a PAN holder type
