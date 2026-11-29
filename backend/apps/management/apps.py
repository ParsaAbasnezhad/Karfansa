from django.apps import AppConfig


class ManagementConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.management"
    verbose_name = "امنیت و مدیریت کنترل"

    def ready(self) -> None:
        from . import signals  # noqa: F401

