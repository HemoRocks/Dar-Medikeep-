"""FAMILY: fingerprint sign-in keys of the Android app (app/family/device_keys.py)."""

import base64

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from app.core.config import settings

BASE = "/api/v1/family/device-keys"


def _phone_key():
    key = ec.generate_private_key(ec.SECP256R1())
    der = key.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    return key, base64.b64encode(der).decode()


def _register(client, headers):
    key, public = _phone_key()
    r = client.post(f"{BASE}/register", json={"public_key": public}, headers=headers)
    assert r.status_code == 201, r.text
    return key, r.json()["key_id"]


def _sign_in(client, key, key_id):
    c = client.post(f"{BASE}/challenge", json={"key_id": key_id}).json()
    sig = key.sign(c["challenge"].encode("ascii"), ec.ECDSA(hashes.SHA256()))
    return client.post(
        f"{BASE}/login",
        json={"key_id": key_id, "state": c["state"], "signature": base64.b64encode(sig).decode()},
    )


class TestDeviceKeys:
    def test_register_needs_sign_in(self, client):
        _, public = _phone_key()
        assert client.post(f"{BASE}/register", json={"public_key": public}).status_code == 401

    def test_fingerprint_sign_in(self, client, user_token_headers):
        key, key_id = _register(client, user_token_headers)
        r = _sign_in(client, key, key_id)
        assert r.status_code == 200, r.text
        assert settings.AUTH_COOKIE_NAME in r.cookies

    def test_other_key_refused(self, client, user_token_headers):
        _, key_id = _register(client, user_token_headers)
        stranger, _ = _phone_key()
        assert _sign_in(client, stranger, key_id).status_code == 401

    def test_removed_key_refused(self, client, user_token_headers):
        key, key_id = _register(client, user_token_headers)
        assert client.delete(f"{BASE}/{key_id}", headers=user_token_headers).status_code == 204
        assert _sign_in(client, key, key_id).status_code == 401

    def test_rsa_key_refused(self, client, user_token_headers):
        r = client.post(f"{BASE}/register", json={"public_key": "bm90IGEga2V5"}, headers=user_token_headers)
        assert r.status_code == 400
