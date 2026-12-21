"""Issue a signed, non-payment store card. Keep changing balances on the server."""
import hashlib
import io
import json
import os
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.serialization import pkcs7
from cryptography.x509.oid import NameOID
from PIL import Image, ImageDraw, ImageFont


def wallet_available():
    return all(os.getenv("K101_"+name) for name in
               ("PASS_TYPE", "TEAM", "CERT", "KEY", "WWDR")) and all(
        Path(os.environ["K101_"+name]).is_file() for name in ("CERT", "KEY", "WWDR"))


def badge(scale):
    side = 29*scale
    image = Image.new("RGB", (side, side), "#ff402e")
    font_file = Path(__file__).resolve().parents[1]/"docs/assets/golos.ttf"
    font = ImageFont.truetype(str(font_file), 15*scale)
    ImageDraw.Draw(image).text((side/2, side/2), "101", fill="black", font=font, anchor="mm")
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def make_pass(number, origin):
    def read(name):
        return Path(os.environ["K101_"+name]).read_bytes()

    team, identifier = os.environ["K101_TEAM"], os.environ["K101_PASS_TYPE"]
    cert = x509.load_pem_x509_certificate(read("CERT"))
    wwdr = x509.load_pem_x509_certificate(read("WWDR"))
    key = serialization.load_pem_private_key(read("KEY"), password=os.getenv("K101_KEY_PASSWORD", "").encode() or None)
    now = datetime.now(timezone.utc)
    if any(not c.not_valid_before_utc <= now < c.not_valid_after_utc for c in (cert, wwdr)):
        raise ValueError("Invalid pass certificate dates")
    cert.verify_directly_issued_by(wwdr)
    for field, value in [(NameOID.USER_ID, identifier), (NameOID.ORGANIZATIONAL_UNIT_NAME, team)]:
        if value not in [attr.value for attr in cert.subject.get_attributes_for_oid(field)]:
            raise ValueError("Pass signing identity mismatch")
    info = {
        "formatVersion": 1, "serialNumber": number, "teamIdentifier": team,
        "passTypeIdentifier": identifier, "organizationName": "Кабинет 101",
        "logoText": "К101", "description": "Карта гостя К101", "sharingProhibited": True,
        "backgroundColor": "rgb(19, 17, 18)", "foregroundColor": "rgb(255, 255, 255)",
        "labelColor": "rgb(255, 95, 78)",
        "barcodes": [{"message": number, "messageEncoding": "iso-8859-1", "format": "PKBarcodeFormatQR"}],
        "storeCard": {
            "secondaryFields": [{"key": "card", "label": "КАРТА ГОСТЯ", "value": "•••• "+number[-8:]}],
            "backFields": [{"key": "profile", "label": "Личный кабинет", "value": origin+"/"},
                           {"key": "address", "label": "Кабинет 101", "value": "Нижний Новгород, Почаинская, 17с"}]
        },
    }
    files = {"pass.json": json.dumps(info, ensure_ascii=False).encode()}
    for scale, suffix in enumerate(["", "@2x", "@3x"], 1):
        files[f"icon{suffix}.png"] = badge(scale)
    # PassKit requires SHA-1 for individual manifest entries and a detached CMS signature.
    manifest = json.dumps({k: hashlib.sha1(v).hexdigest() for k, v in files.items()}).encode()
    files["manifest.json"] = manifest
    files["signature"] = (pkcs7.PKCS7SignatureBuilder().set_data(manifest)
        .add_signer(cert, key, hashes.SHA256()).add_certificate(wwdr)
        .sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.Binary, pkcs7.PKCS7Options.DetachedSignature]))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as bundle:
        for name, value in files.items():
            bundle.writestr(name, value)
    out.seek(0)
    return out
