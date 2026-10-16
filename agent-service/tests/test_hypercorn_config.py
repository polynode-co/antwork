"""The ASGI server config: HTTP/2-capable Hypercorn, logging through our handler."""

import logging

from app import hypercorn_config as cfg


def test_binds_cloud_runs_port():
    assert cfg.bind == ["0.0.0.0:8080"]


def test_errors_go_through_a_logger_that_propagates_to_the_json_handler():
    assert isinstance(cfg.errorlog, logging.Logger)
    assert cfg.errorlog.name == "hypercorn.error"


def test_no_access_log_cloud_run_already_logs_requests():
    assert cfg.accesslog is None


def test_shuts_down_inside_cloud_runs_sigterm_window():
    assert 0 < cfg.graceful_timeout < 10


def test_keeps_idle_connections_open_for_cloud_runs_front_end():
    assert cfg.keep_alive_timeout > 600
