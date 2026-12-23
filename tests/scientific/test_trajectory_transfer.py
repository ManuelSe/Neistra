from http.client import HTTPConnection
from http.server import HTTPServer
from threading import Thread

import numpy as np
import pytest

from tests.support.trajectory_transfer import handler, reference, sample


def test_reference_motion_preserves_order() -> None:
    base = reference(11)
    assert base.shape == (11011, 3)
    np.testing.assert_allclose(base[1001] - base[0], [60, 0, 0])
    np.testing.assert_allclose(base[10010] - base[0], [0, 60, 0])
    first = sample(base, 0)
    second = sample(base, 1)
    assert first[0, 0] == base[0, 0]
    assert second[0, 0] == pytest.approx(base[0, 0] + 0.3 * np.sin(0.35))
    np.testing.assert_array_equal(base[:, 1:], second[:, 1:])


def test_transfer_serves_only_the_requested_sample_to_the_benchmark() -> None:
    base = reference(1)
    calls: list[int] = []

    def read(index: int) -> np.ndarray[tuple[int, int], np.dtype[np.float32]]:
        calls.append(index)
        return sample(base, index).astype(">f4")

    with HTTPServer(("127.0.0.1", 0), handler(read, len(base), 3)) as server:
        thread = Thread(target=server.serve_forever, args=(0.01,))
        thread.start()
        try:
            origin = "http://127.0.0.1:52442"
            for route, source, expected in [
                ("/1001/2", "null", 403),
                ("/1001/3", origin, 404),
                ("/1000/1", origin, 404),
                ("/1001/2", origin, 200),
            ]:
                client = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                client.request("GET", route, headers={"Origin": source})
                response = client.getresponse()
                assert response.status == expected
                payload = response.read()
                if expected == 200:
                    assert response.getheader("Cache-Control") == "no-store"
                    assert payload == sample(base, 2).astype("<f4").tobytes()
                client.close()
            assert calls == [2]
        finally:
            server.shutdown()
            thread.join()
