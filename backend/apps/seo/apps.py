from django.apps import AppConfig


class SeoConfig(AppConfig):
    name = "apps.seo"

    def ready(self) -> None:
        from . import checks  # noqa: F401
