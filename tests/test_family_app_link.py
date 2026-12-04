"""FAMILY: Android app sign-in through the browser (app/family/app_link.py)."""

import secrets

from app.family.app_link import challenge_of

BASE = "/api/v1/family/app-link"


def _verifier():
    return secrets.token_urlsafe(48)


def _code(client, headers, verifier):
    r = client.post(f"{BASE}/code", json={"challenge": challenge_of(verifier)}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()["code"]


class TestAppLink:
    def test_code_needs_sign_in(self, client):
        r = client.post(f"{BASE}/code", json={"challenge": challenge_of(_verifier())})
        assert r.status_code == 401

    def test_redeem_signs_the_app_in_once(self, client, user_token_headers, test_user):
        verifier = _verifier()
        code = _code(client, user_token_headers, verifier)

        r = client.post(f"{BASE}/redeem", json={"code": code, "verifier": verifier})
        assert r.status_code == 200, r.text
        assert r.json().get("access_token")
        assert "set-cookie" in r.headers

        again = client.post(f"{BASE}/redeem", json={"code": code, "verifier": verifier})
        assert again.status_code == 401

    def test_wrong_verifier_refused(self, client, user_token_headers):
        code = _code(client, user_token_headers, _verifier())
        r = client.post(f"{BASE}/redeem", json={"code": code, "verifier": _verifier()})
        assert r.status_code == 401

    def test_forged_code_refused(self, client):
        r = client.post(f"{BASE}/redeem", json={"code": "not-a-code", "verifier": _verifier()})
        assert r.status_code == 401
