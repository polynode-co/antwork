"""Unit tests for pure MCP server helpers (char limits, platform validation)."""

from __future__ import annotations

from app.mcp import server


class TestValidatePlatforms:
    def test_none_and_empty_are_ok(self):
        assert server._validate_platforms(None) is None
        assert server._validate_platforms([]) is None

    def test_all_valid_returns_none(self):
        assert server._validate_platforms(["linkedin", "x", "threads"]) is None

    def test_invalid_platform_reported(self):
        msg = server._validate_platforms(["linkedin", "myspace"])
        assert msg is not None
        assert "myspace" in msg


class TestPostAccountId:
    def test_extracts_non_empty_string(self):
        assert server._post_account_id({"accountId": "acc-1"}) == "acc-1"

    def test_missing_empty_or_non_string_is_none(self):
        assert server._post_account_id({}) is None
        assert server._post_account_id({"accountId": ""}) is None
        assert server._post_account_id({"accountId": 123}) is None


class TestChatGptFileUrlGuard:
    """`download_url` is a tool argument, so it is attacker-adjacent input.

    Without the host allowlist this tool would fetch any URL the model could be
    talked into passing, from inside the agent-service's egress.
    """

    def test_accepts_openai_file_hosts(self):
        assert server._is_chatgpt_file_url(
            "https://files.oaiusercontent.com/file-abc123/photo.png"
        )
        assert server._is_chatgpt_file_url("https://oaiusercontent.com/file-x")
        # A subdomain of an allowed host is still that host's.
        assert server._is_chatgpt_file_url("https://cdn.oaiusercontent.com/file-y")

    def test_accepts_openai_azure_blob_hosts(self):
        # Two storage accounts ChatGPT's file links come from.
        for host in ("oaisdmntprdenmarkeast", "oaisdmntprnznorth"):
            assert server._is_chatgpt_file_url(
                f"https://{host}.blob.core.windows.net/files/file_1?se=2026&sig=x"
            )

    def test_rejects_other_azure_blob_accounts(self):
        # Anyone can create a storage account; only OpenAI's prefix is trusted.
        assert not server._is_chatgpt_file_url("https://evil.blob.core.windows.net/x")
        assert not server._is_chatgpt_file_url("https://blob.core.windows.net/x")
        assert not server._is_chatgpt_file_url(
            "https://oaisdmntprd.blob.core.windows.net.evil.com/x"
        )
        assert not server._is_chatgpt_file_url(
            "https://x.oaisdmntprd.blob.core.windows.net/x"
        )
        assert not server._is_chatgpt_file_url(
            "http://oaisdmntprdenmarkeast.blob.core.windows.net/x"
        )

    def test_rejects_the_mobile_placeholder(self):
        """The bug this tool has to fail clearly on rather than obscurely.

        ChatGPT's mobile apps send a bare token instead of a file object. It is
        a valid `str`, so it passes schema validation and arrives here.
        """
        assert not server._is_chatgpt_file_url("chat_upload")
        assert not server._is_chatgpt_file_url("chat_upload://image_0")

    def test_rejects_other_hosts(self):
        assert not server._is_chatgpt_file_url("https://example.com/evil.png")
        # Suffix matching must not be substring matching.
        assert not server._is_chatgpt_file_url("https://oaiusercontent.com.evil.com/x")
        assert not server._is_chatgpt_file_url("https://notoaiusercontent.com/x")

    def test_requires_https(self):
        assert not server._is_chatgpt_file_url("http://files.oaiusercontent.com/f")
        assert not server._is_chatgpt_file_url("file:///etc/passwd")
        # Cloud metadata, the classic SSRF target.
        assert not server._is_chatgpt_file_url("http://169.254.169.254/computeMetadata/v1/")

    def test_malformed_input_is_false_not_an_exception(self):
        for bad in ("", "   ", "https://", "://x", "https://[oops"):
            assert not server._is_chatgpt_file_url(bad)


class TestChatGptFileSchema:
    """The Apps SDK fixes this shape. Drift and ChatGPT stops sending files.

    Reference: a parameter named in `_meta["openai/fileParams"]` must declare
    exactly these four properties and require exactly `download_url` and
    `file_id`.
    """

    def test_declares_exactly_the_four_documented_properties(self):
        schema = server.ChatGptFile.model_json_schema()
        assert set(schema["properties"]) == {
            "download_url",
            "file_id",
            "mime_type",
            "file_name",
        }

    def test_requires_exactly_download_url_and_file_id(self):
        schema = server.ChatGptFile.model_json_schema()
        assert set(schema["required"]) == {"download_url", "file_id"}

    def test_tolerates_extra_runtime_fields(self):
        """ChatGPT has been seen sending `size`; that must not fail the call."""
        parsed = server.ChatGptFile.model_validate(
            {
                "download_url": "https://files.oaiusercontent.com/f",
                "file_id": "file-1",
                "size": 123456,
            }
        )
        assert parsed.file_id == "file-1"
        # Absent optionals read as empty, not None — the schema declares them
        # as plain strings so ChatGPT sees the documented shape.
        assert parsed.mime_type == ""
        assert parsed.file_name == ""
