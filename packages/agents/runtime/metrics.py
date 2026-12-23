"""AI metrics for the agents.

Counts are kept in memory (for tests, evals and the demo) and, when the
OpenTelemetry API is installed, also sent as OpenTelemetry metrics so D's
Prometheus and Grafana can show them.

Metric names:
- recoverai_agent_runs_total{agent, status}
- recoverai_agent_rejections_total{agent}   output failed the output check
- recoverai_agent_failures_total{agent}     no usable output after all attempts
- recoverai_agent_run_seconds{agent}
"""

from collections import Counter
from dataclasses import dataclass, field

try:
    from opentelemetry import metrics as _otel_metrics
except ImportError:  # pragma: no cover - OpenTelemetry is optional
    _otel_metrics = None


@dataclass
class AgentMetrics:
    runs: Counter = field(default_factory=Counter)
    rejections: Counter = field(default_factory=Counter)
    failures: Counter = field(default_factory=Counter)
    seconds: dict[str, list[float]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self._otel = None
        if _otel_metrics is not None:
            meter = _otel_metrics.get_meter("recoverai.agents")
            self._otel = {
                "runs": meter.create_counter("recoverai_agent_runs_total"),
                "rejections": meter.create_counter("recoverai_agent_rejections_total"),
                "failures": meter.create_counter("recoverai_agent_failures_total"),
                "seconds": meter.create_histogram("recoverai_agent_run_seconds", unit="s"),
            }

    def record_run(self, agent: str, status: str, seconds: float) -> None:
        self.runs[(agent, status)] += 1
        self.seconds.setdefault(agent, []).append(seconds)
        if self._otel:
            self._otel["runs"].add(1, {"agent": agent, "status": status})
            self._otel["seconds"].record(seconds, {"agent": agent})

    def record_rejection(self, agent: str) -> None:
        self.rejections[agent] += 1
        if self._otel:
            self._otel["rejections"].add(1, {"agent": agent})

    def record_failure(self, agent: str) -> None:
        self.failures[agent] += 1
        if self._otel:
            self._otel["failures"].add(1, {"agent": agent})

    def snapshot(self) -> dict:
        return {
            "runs": {f"{a}:{s}": n for (a, s), n in self.runs.items()},
            "rejections": dict(self.rejections),
            "failures": dict(self.failures),
        }
