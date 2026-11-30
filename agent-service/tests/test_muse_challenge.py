"""Muse fetches /.well-known/muse-challenge/<token> to verify api.antwork.io (#3653).

The body must be exactly `muse-challenge=<token>` as text/plain, with a 200,
no redirect and no cookie. Only tokens in the allow-list answer.
"""

from fastapi.testclient import TestClient

from app.main import MUSE_CHALLENGE_TOKENS, app

client = TestClient(app)

TOKEN = "fe923689f94dea9fc2b94248e6246563bc85b4fea8ed8140e4d08df015e18e4a"


def test_listed_token_answers_with_the_challenge_body():
    response = client.get(f"/.well-known/muse-challenge/{TOKEN}", follow_redirects=False)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    assert response.text.rstrip("\n") == f"muse-challenge={TOKEN}"
    assert "set-cookie" not in response.headers


def test_every_listed_token_answers():
    for token in MUSE_CHALLENGE_TOKENS:
        response = client.get(f"/.well-known/muse-challenge/{token}")
        assert response.status_code == 200
        assert response.text == f"muse-challenge={token}"


def test_unknown_token_is_a_404():
    for token in ("0" * 64, TOKEN[:-1], TOKEN.upper(), "anything"):
        response = client.get(f"/.well-known/muse-challenge/{token}")
        assert response.status_code == 404, token
        assert "muse-challenge=" not in response.text


def test_bare_path_is_a_404():
    assert client.get("/.well-known/muse-challenge/").status_code == 404
    assert client.get("/.well-known/muse-challenge").status_code == 404
