from django.apps import AppConfig


class TransportationConfig(AppConfig):
    name = "apps.transportation"
    label = "transportation"
    verbose_name = "Transportation"

    def ready(self) -> None:
        # Also clean files when a company is deleted through Django's cascade.
        from . import signals  # noqa: F401
