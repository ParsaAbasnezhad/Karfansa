from django.conf import settings
from django.core import checks
from django.core.exceptions import ImproperlyConfigured

from .bundle import load_bundle


@checks.register()
def check_frontend_bundle(app_configs=None, **kwargs):
    if not settings.SEO_BUNDLE_REQUIRED:
        return []
    try:
        load_bundle()
    except ImproperlyConfigured as error:
        return [checks.Error(str(error), id="seo.E001")]
    return []
