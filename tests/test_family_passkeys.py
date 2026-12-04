"""FAMILY: passkey sign-in (app/family/passkeys.py) and stay-signed-in
renewal (app/family/session_renewal.py).

A small software authenticator (an EC P-256 key, "none" attestation) plays
the part of the phone, so the whole add-then-sign-in round trip is checked.
"""

import hashlib
import json
import os
import time
from datetime import datetime, timedelta, timezone

import cbor2
import jwt
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url

from app.core.config import settings
from app.family import session_renewal
from app.family.passkey_models import FamilyPasskey
from app.family.passkeys import relying_party

BASE = "/api/v1/family/passkeys"
ORIGIN = "http://localhost"
HEADERS = {"Origin": ORIGIN, "Host": "localhost"}


class SoftAuthenticator:
    def __init__(self, rp_id="localhost"):
        self.rp_id = rp_id
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.credential_id = os.urandom(16)
        self.user_handle = None
        self.count = 0

    def _cose_key(self):
        nums = self.key.public_key().public_numbers()
        return cbor2.dumps(
            {
                1: 2,  # EC2
                3: -7,  # ES256
                -1: 1,  # P-256
                -2: nums.x.to_bytes(32, "big"),
                -3: nums.y.to_bytes(32, "big"),
            }
        )

    def _client_data(self, kind, challenge_b64):
        return json.dumps(
            {"type": kind, "challenge": challenge_b64, "origin": ORIGIN}
        ).encode()

    def create(self, options):
        o = json.loads(options)
        self.user_handle = o["user"]["id"]
        rp_hash = hashlib.sha256(self.rp_id.encode()).digest()
        flags = bytes([0x01 | 0x04 | 0x40])  # user present, verified, attested data
        auth_data = (
            rp_hash
            + flags
            + self.count.to_bytes(4, "big")
            + bytes(16)  # AAGUID
            + len(self.credential_id).to_bytes(2, "big")
            + self.credential_id
            + self._cose_key()
        )
        attestation = cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": auth_data})
        cid = bytes_to_base64url(self.credential_id)
        return {
            "id": cid,
            "rawId": cid,
            "type": "public-key",
            "clientExtensionResults": {},
            "response": {
                "clientDataJSON": bytes_to_base64url(
                    self._client_data("webauthn.create", o["challenge"])
                ),
                "attestationObject": bytes_to_base64url(attestation),
                "transports": ["internal"],
            },
        }

    def get(self, options, credential_id=None):
        o = json.loads(options)
        self.count += 1
        rp_hash = hashlib.sha256(self.rp_id.encode()).digest()
        auth_data = rp_hash + bytes([0x01 | 0x04]) + self.count.to_bytes(4, "big")
        client_data = self._client_data("webauthn.get", o["challenge"])
        signature = self.key.sign(
            auth_data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256())
        )
        cid = bytes_to_base64url(credential_id or self.credential_id)
        return {
            "id": cid,
            "rawId": cid,
            "type": "public-key",
            "clientExtensionResults": {},
            "response": {
                "clientDataJSON": bytes_to_base64url(client_data),
                "authenticatorData": bytes_to_base64url(auth_data),
                "signature": bytes_to_base64url(signature),
                "userHandle": self.user_handle,
            },
        }


def _add_passkey(client, headers, authenticator):
    r = client.post(f"{BASE}/register/options", json={}, headers={**headers, **HEADERS})
    assert r.status_code == 200, r.text
    body = r.json()
    r = client.post(
        f"{BASE}/register/verify",
        json={
            "state": body["state"],
            "credential": authenticator.create(body["options"]),
            "name": "Test phone",
        },
        headers={**headers, **HEADERS},
    )
    assert r.status_code == 201, r.text
    return r.json()


def _sign_in(client, authenticator, **kw):
    r = client.post(f"{BASE}/login/options", json={}, headers=HEADERS)
    assert r.status_code == 200, r.text
    body = r.json()
    return client.post(
        f"{BASE}/login/verify",
        json={"state": body["state"], "credential": authenticator.get(body["options"], **kw)},
        headers=HEADERS,
    )


class TestRelyingParty:
    class _Req:
        def __init__(self, headers):
            self.headers = headers

    def test_env_wins(self, monkeypatch):
        monkeypatch.setenv("FAMILY_WEBAUTHN_RP_ID", "nas.example.ts.net")
        monkeypatch.delenv("FAMILY_WEBAUTHN_ORIGINS", raising=False)
        rp, origins = relying_party(self._Req({}))
        assert rp == "nas.example.ts.net"
        assert origins == ["https://nas.example.ts.net"]

    def test_origin_must_match_host(self, monkeypatch):
        monkeypatch.delenv("FAMILY_WEBAUTHN_RP_ID", raising=False)
        with pytest.raises(Exception):
            relying_party(
                self._Req({"origin": "https://evil.example", "host": "nas.example"})
            )

    def test_plain_http_off_localhost_refused(self, monkeypatch):
        monkeypatch.delenv("FAMILY_WEBAUTHN_RP_ID", raising=False)
        with pytest.raises(Exception):
            relying_party(
                self._Req({"origin": "http://192.168.1.5:8005", "host": "192.168.1.5:8005"})
            )

    def test_https_behind_proxy(self, monkeypatch):
        monkeypatch.delenv("FAMILY_WEBAUTHN_RP_ID", raising=False)
        rp, origins = relying_party(
            self._Req(
                {
                    "origin": "https://nas.example.ts.net",
                    "host": "127.0.0.1:8000",
                    "x-forwarded-host": "nas.example.ts.net",
                }
            )
        )
        assert rp == "nas.example.ts.net"
        assert origins == ["https://nas.example.ts.net"]


class TestPasskeyRoundTrip:
    @pytest.fixture(autouse=True)
    def _no_env(self, monkeypatch):
        monkeypatch.delenv("FAMILY_WEBAUTHN_RP_ID", raising=False)
        monkeypatch.delenv("FAMILY_WEBAUTHN_ORIGINS", raising=False)

    def test_add_list_sign_in_remove(self, client, user_token_headers, test_user, db_session):
        phone = SoftAuthenticator()
        added = _add_passkey(client, user_token_headers, phone)
        assert added["name"] == "Test phone"

        r = client.get(f"{BASE}/", headers=user_token_headers)
        assert [p["id"] for p in r.json()] == [added["id"]]

        r = _sign_in(client, phone)
        assert r.status_code == 200, r.text
        assert settings.AUTH_COOKIE_NAME in r.cookies
        assert r.json()

        stored = db_session.query(FamilyPasskey).get(added["id"])
        db_session.refresh(stored)
        assert stored.sign_count == 1
        assert stored.last_used_at is not None

        r = client.delete(f"{BASE}/{added['id']}", headers=user_token_headers)
        assert r.status_code == 204
        assert _sign_in(client, phone).status_code == 401

    def test_same_passkey_twice_refused(self, client, user_token_headers):
        phone = SoftAuthenticator()
        _add_passkey(client, user_token_headers, phone)
        r = client.post(
            f"{BASE}/register/options", json={}, headers={**user_token_headers, **HEADERS}
        )
        body = r.json()
        excluded = json.loads(body["options"])["excludeCredentials"]
        assert excluded and excluded[0]["id"] == bytes_to_base64url(phone.credential_id)
        r = client.post(
            f"{BASE}/register/verify",
            json={"state": body["state"], "credential": phone.create(body["options"])},
            headers={**user_token_headers, **HEADERS},
        )
        assert r.json().get("error_code") == "PASSKEY_EXISTS" or r.status_code == 400

    def test_unknown_passkey(self, client):
        r = _sign_in(client, SoftAuthenticator())
        assert r.status_code == 401

    def test_wrong_key_fails(self, client, user_token_headers):
        phone = SoftAuthenticator()
        _add_passkey(client, user_token_headers, phone)
        impostor = SoftAuthenticator()
        r = _sign_in(client, impostor, credential_id=phone.credential_id)
        assert r.status_code == 401

    def test_register_state_cannot_sign_in(self, client, user_token_headers):
        phone = SoftAuthenticator()
        _add_passkey(client, user_token_headers, phone)
        r = client.post(
            f"{BASE}/register/options", json={}, headers={**user_token_headers, **HEADERS}
        )
        state = r.json()["state"]
        r = client.post(
            f"{BASE}/login/verify",
            json={"state": state, "credential": phone.get(r.json()["options"])},
            headers=HEADERS,
        )
        assert r.status_code == 400

    def test_other_users_passkey_cannot_be_removed(
        self, client, user_token_headers, admin_token_headers
    ):
        added = _add_passkey(client, user_token_headers, SoftAuthenticator())
        r = client.delete(f"{BASE}/{added['id']}", headers=admin_token_headers)
        assert r.status_code == 404

    def test_needs_sign_in_to_add(self, client):
        r = client.post(f"{BASE}/register/options", json={}, headers=HEADERS)
        assert r.status_code == 401


def _token(age_seconds, lifetime_seconds, typ="access"):
    now = datetime.now(timezone.utc)
    iat = now - timedelta(seconds=age_seconds)
    return jwt.encode(
        {
            "sub": "someone",
            "typ": typ,
            "sv": 3,
            "iat": iat,
            "exp": iat + timedelta(seconds=lifetime_seconds),
        },
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )


class TestStaySignedIn:
    def test_default_is_thirty_days(self, monkeypatch):
        monkeypatch.delenv("FAMILY_STAY_SIGNED_IN_DAYS", raising=False)
        assert session_renewal.stay_signed_in_minutes() == 30 * 24 * 60

    @pytest.fixture(autouse=True)
    def _thirty_days(self, monkeypatch):
        monkeypatch.setenv("FAMILY_STAY_SIGNED_IN_DAYS", "30")

    def test_fresh_token_not_renewed(self):
        assert session_renewal.renewed_token(_token(60, 3600)) is None

    def test_old_token_renewed_keeping_claims(self):
        renewed = session_renewal.renewed_token(_token(2000, 3600))
        assert renewed
        token, seconds = renewed
        assert seconds == 30 * 24 * 3600
        claims = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        assert claims["sv"] == 3 and claims["sub"] == "someone"
        assert claims["exp"] - time.time() > 29 * 24 * 3600

    def test_other_token_types_not_renewed(self):
        assert session_renewal.renewed_token(_token(2000, 3600, typ="mfa")) is None

    def test_turned_off(self, monkeypatch):
        monkeypatch.setenv("FAMILY_STAY_SIGNED_IN_DAYS", "0")
        assert session_renewal.renewed_token(_token(2000, 3600)) is None
