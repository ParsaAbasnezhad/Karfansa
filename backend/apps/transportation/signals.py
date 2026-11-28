"""File cleanup for deletion paths outside the gallery service."""

import logging

from django.db import transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver

from .models import TransportCompanyImage

logger = logging.getLogger(__name__)


@receiver(post_delete, sender=TransportCompanyImage)
def cleanup_deleted_image(sender, instance: TransportCompanyImage, **kwargs: object) -> None:
    name = instance.image.name
    storage = instance.image.storage
    if not name or not name.startswith("transportation/gallery/"):
        return

    def remove_if_unreferenced() -> None:
        if TransportCompanyImage.objects.filter(image=name).exists():
            return
        try:
            storage.delete(name)
        except OSError:
            logger.exception("Could not clean transportation gallery image %s", name)

    transaction.on_commit(remove_if_unreferenced)
