from prefect.events.clients import PrefectEventsClient
from prefect.events.worker import EventsWorker
from prefect.logging.handlers import APILogWorker


def configure_delivery() -> None:
    """Acknowledge every event before this short-lived execution process exits."""
    EventsWorker.set_client_override(PrefectEventsClient, checkpoint_every=1)


def flush_delivery() -> None:
    """Finish queued task events and API logs while their worker threads are alive."""
    EventsWorker.instance().drain()
    APILogWorker.instance().drain()
