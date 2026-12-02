from django.apps import AppConfig


class GeographyConfig(AppConfig):
    name = "apps.geography"
    label = "geography"
    verbose_name = "جغرافیا"

    def ready(self) -> None:
        from . import signals  # noqa: F401
