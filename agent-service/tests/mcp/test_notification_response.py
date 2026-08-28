"""A POST carrying only notifications gets 202, not a 500.

Without this a healthy service answers 500s: in stateless mode the handler
returns without emitting anything for a body it has no reply for, and the ASGI
server turns "ASGI callable returned without starting response" into a 500, for
`notifications/*` the client never waited for.
no reply for, and uvicorn turns "ASGI callable returned without starting
"""

from app.main import _is_notification_only


class TestIsNotificationOnly:
    def test_notification_has_a_method_and_no_id(self):
        assert _is_notification_only({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def test_a_request_carries_an_id(self):
        # The distinction the whole fix turns on: this one expects an answer,
        # so a missing response is a real fault and must keep its 500.
        assert not _is_notification_only(
            {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
        )

    def test_id_of_zero_still_counts_as_a_request(self):
        # `0` is falsy. Testing presence rather than truthiness is the reason
        # this is written as `"id" not in parsed`.
        assert not _is_notification_only({"jsonrpc": "2.0", "id": 0, "method": "tools/list"})

    def test_null_id_is_still_a_request(self):
        assert not _is_notification_only({"jsonrpc": "2.0", "id": None, "method": "x"})

    def test_batch_of_notifications(self):
        assert _is_notification_only(
            [
                {"jsonrpc": "2.0", "method": "notifications/initialized"},
                {"jsonrpc": "2.0", "method": "notifications/cancelled"},
            ]
        )

    def test_batch_containing_one_request_is_not_notification_only(self):
        # A mixed batch must be answered, so it cannot take the 202 path.
        assert not _is_notification_only(
            [
                {"jsonrpc": "2.0", "method": "notifications/initialized"},
                {"jsonrpc": "2.0", "id": 7, "method": "tools/list"},
            ]
        )

    def test_empty_batch_is_not_notification_only(self):
        assert not _is_notification_only([])

    def test_unparseable_body_is_not_notification_only(self):
        # `_safe_parse_json` returns None on a body it cannot read; that must
        # not be mistaken for "nothing to answer".
        assert not _is_notification_only(None)
        assert not _is_notification_only("not json")

    def test_a_response_expects_no_reply_even_though_it_has_an_id(self):
        # The case that made the first version of the predicate wrong: a
        # JSON-RPC *response* carries an `id` but no `method`, and the spec
        # gives it 202 like a notification. Testing "no id" alone got this
        # backwards and would have left it on the 500 path.
        assert _is_notification_only({"jsonrpc": "2.0", "id": 1, "result": {}})
        assert _is_notification_only([{"jsonrpc": "2.0", "id": 1, "result": {}}])

    def test_a_dict_with_neither_method_nor_id_is_not_a_request(self):
        assert _is_notification_only({"jsonrpc": "2.0"})
