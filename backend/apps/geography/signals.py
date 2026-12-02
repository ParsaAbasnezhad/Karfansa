from django.db.models.signals import m2m_changed, post_delete, post_save
from django.dispatch import receiver

from apps.organizations.models import Industry, Product

from .cache import invalidate_geography_content_cache
from .models import Province, ProvinceIndustry, ProvinceStatistics


def _bump_cache(**_kwargs) -> None:
    invalidate_geography_content_cache()


@receiver(post_save, sender=Province)
@receiver(post_delete, sender=Province)
@receiver(post_save, sender=ProvinceIndustry)
@receiver(post_delete, sender=ProvinceIndustry)
@receiver(post_save, sender=ProvinceStatistics)
@receiver(post_delete, sender=ProvinceStatistics)
@receiver(post_save, sender=Industry)
@receiver(post_delete, sender=Industry)
@receiver(post_save, sender=Product)
@receiver(post_delete, sender=Product)
def geography_content_changed(**kwargs) -> None:
    _bump_cache()


@receiver(m2m_changed, sender=ProvinceIndustry.active_cities.through)
@receiver(m2m_changed, sender=Industry.products.through)
def geography_m2m_changed(**kwargs) -> None:
    if kwargs.get("action") in {
        "post_add",
        "post_remove",
        "post_clear",
    }:
        _bump_cache()
