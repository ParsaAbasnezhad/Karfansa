"""Persian Unfold sidebar groups for the Karfansa Control Center."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from django.http import HttpRequest
from django.urls import NoReverseMatch, reverse


def _link(viewname: str) -> str:
    try:
        return reverse(viewname)
    except NoReverseMatch:
        return "#"


def _item(
    title: str,
    *,
    icon: str,
    link: str,
    permission: Callable[[HttpRequest], bool] | None = None,
) -> dict[str, Any]:
    item: dict[str, Any] = {"title": title, "icon": icon, "link": link}
    if permission is not None:
        item["permission"] = permission
    return item


def _perm(*codenames: str) -> Callable[[HttpRequest], bool]:
    def check(request: HttpRequest) -> bool:
        user = request.user
        if not user.is_authenticated:
            return False
        if user.is_superuser:
            return True
        return any(user.has_perm(code) for code in codenames)

    return check


def sidebar_navigation(request: HttpRequest) -> list[dict[str, Any]]:
    """Build sidebar sections; Unfold hides items the current user cannot open."""
    return [
        {
            "title": "داشبورد",
            "separator": True,
            "items": [
                _item(
                    "نمای کلی",
                    icon="dashboard",
                    link=_link("admin:index"),
                ),
            ],
        },
        {
            "title": "کاربران و حساب‌های کاربری",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "کاربران",
                    icon="person",
                    link=_link("admin:accounts_user_changelist"),
                    permission=_perm("accounts.view_user"),
                ),
                _item(
                    "اهداف و سرنخ‌ها",
                    icon="flag",
                    link=_link("admin:intents_userintent_changelist"),
                    permission=_perm("intents.view_userintent"),
                ),
            ],
        },
        {
            "title": "شرکت‌ها و اشخاص حقیقی",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "شرکت‌ها",
                    icon="apartment",
                    link=_link("admin:organizations_organization_changelist"),
                    permission=_perm("organizations.view_organization"),
                ),
                _item(
                    "اعضای شرکت",
                    icon="group",
                    link=_link("admin:organizations_organizationmember_changelist"),
                    permission=_perm("organizations.view_organizationmember"),
                ),
                _item(
                    "صنایع",
                    icon="category",
                    link=_link("admin:organizations_industry_changelist"),
                    permission=_perm("organizations.view_industry"),
                ),
                _item(
                    "محصولات مرجع",
                    icon="inventory_2",
                    link=_link("admin:organizations_product_changelist"),
                    permission=_perm("organizations.view_product"),
                ),
                _item(
                    "پروفایل‌های فردی",
                    icon="badge",
                    link=_link("admin:services_sellerprofile_changelist"),
                    permission=_perm("services.view_sellerprofile"),
                ),
                _item(
                    "مدارک احراز هویت",
                    icon="verified_user",
                    link=_link("admin:organizations_verificationdocument_changelist"),
                    permission=_perm("organizations.view_verificationdocument"),
                ),
            ],
        },
        {
            "title": "محصولات و خدمات",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "فهرست محصولات و خدمات",
                    icon="storefront",
                    link=_link("admin:services_productlisting_changelist"),
                    permission=_perm("services.view_productlisting"),
                ),
                _item(
                    "دسته‌بندی خدمات",
                    icon="sell",
                    link=_link("admin:services_servicecategory_changelist"),
                    permission=_perm("services.view_servicecategory"),
                ),
                _item(
                    "درخواست‌های مشتریان",
                    icon="mail",
                    link=_link("admin:services_productinquiry_changelist"),
                    permission=_perm("services.view_productinquiry"),
                ),
            ],
        },
        {
            "title": "فرصت‌های تجاری",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "فرصت‌ها",
                    icon="handshake",
                    link=_link("admin:trade_tradeopportunity_changelist"),
                    permission=_perm("trade.view_tradeopportunity"),
                ),
            ],
        },
        {
            "title": "حمل‌ونقل",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "شرکت‌های حمل‌ونقل",
                    icon="local_shipping",
                    link=_link("admin:transportation_transportcompany_changelist"),
                    permission=_perm("transportation.view_transportcompany"),
                ),
                _item(
                    "گالری تصاویر",
                    icon="photo_library",
                    link=_link("admin:transportation_transportcompanyimage_changelist"),
                    permission=_perm("transportation.view_transportcompanyimage"),
                ),
                _item(
                    "انواع حمل",
                    icon="directions",
                    link=_link("admin:transportation_transportmode_changelist"),
                    permission=_perm("transportation.view_transportmode"),
                ),
                _item(
                    "انواع وسیله",
                    icon="directions_car",
                    link=_link("admin:transportation_vehicletype_changelist"),
                    permission=_perm("transportation.view_vehicletype"),
                ),
            ],
        },
        {
            "title": "استان‌ها و مناطق جغرافیایی",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "کشورها",
                    icon="public",
                    link=_link("admin:geography_country_changelist"),
                    permission=_perm("geography.view_country"),
                ),
                _item(
                    "استان‌ها",
                    icon="map",
                    link=_link("admin:geography_province_changelist"),
                    permission=_perm("geography.view_province"),
                ),
                _item(
                    "شهرها",
                    icon="location_city",
                    link=_link("admin:geography_city_changelist"),
                    permission=_perm("geography.view_city"),
                ),
            ],
        },
        {
            "title": "تحلیل‌ها و گزارش‌ها",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "گزارش‌ها",
                    icon="analytics",
                    link=_link("admin:analysis_analysisreport_changelist"),
                    permission=_perm("analysis.view_analysisreport"),
                ),
                _item(
                    "دسته‌بندی‌ها",
                    icon="folder",
                    link=_link("admin:analysis_analysiscategory_changelist"),
                    permission=_perm("analysis.view_analysiscategory"),
                ),
                _item(
                    "نویسندگان",
                    icon="edit_note",
                    link=_link("admin:analysis_analysisauthor_changelist"),
                    permission=_perm("analysis.view_analysisauthor"),
                ),
            ],
        },
        {
            "title": "درخواست‌های همکاری",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "پیام‌های تماس",
                    icon="contact_mail",
                    link=_link("admin:contact_contactmessage_changelist"),
                    permission=_perm("contact.view_contactmessage"),
                ),
            ],
        },
        {
            "title": "احراز هویت و بررسی مدارک",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "مدارک شرکت‌ها",
                    icon="description",
                    link=_link("admin:organizations_verificationdocument_changelist"),
                    permission=_perm("organizations.view_verificationdocument"),
                ),
                _item(
                    "لاگ کسب‌وکار",
                    icon="history",
                    link=_link("admin:organizations_businessauditlog_changelist"),
                    permission=_perm("organizations.view_businessauditlog"),
                ),
            ],
        },
        {
            "title": "تبلیغات و مدیریت محتوا",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "تبلیغات",
                    icon="campaign",
                    link=_link("admin:advertising_advertisement_changelist"),
                    permission=_perm("advertising.view_advertisement"),
                ),
            ],
        },
        {
            "title": "پشتیبانی",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "تیکت‌ها",
                    icon="support_agent",
                    link=_link("admin:support_supportticket_changelist"),
                    permission=_perm("support.view_supportticket"),
                ),
            ],
        },
        {
            "title": "مدیران و سطوح دسترسی",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "پروفایل مدیران",
                    icon="admin_panel_settings",
                    link=_link("admin:management_adminprofile_changelist"),
                    permission=_perm("management.view_adminprofile"),
                ),
                _item(
                    "نقش‌های مدیریتی",
                    icon="security",
                    link=_link("admin:management_adminrole_changelist"),
                    permission=_perm("management.view_adminrole"),
                ),
                _item(
                    "تخصیص نقش",
                    icon="assignment_ind",
                    link=_link("admin:management_adminroleassignment_changelist"),
                    permission=_perm("management.view_adminroleassignment"),
                ),
                _item(
                    "گروه‌های Django",
                    icon="groups",
                    link=_link("admin:auth_group_changelist"),
                    permission=_perm("auth.view_group"),
                ),
            ],
        },
        {
            "title": "امنیت و گزارش فعالیت‌ها",
            "separator": True,
            "collapsible": True,
            "items": [
                _item(
                    "رویدادهای ممیزی",
                    icon="policy",
                    link=_link("admin:management_adminauditevent_changelist"),
                    permission=_perm("management.view_adminauditevent"),
                ),
                _item(
                    "نشست‌های مدیریتی",
                    icon="devices",
                    link=_link("admin:management_adminsession_changelist"),
                    permission=_perm("management.view_adminsession"),
                ),
                _item(
                    "دسترسی شیءمحور",
                    icon="lock",
                    link=_link("admin:management_adminobjectgrant_changelist"),
                    permission=_perm("management.view_adminobjectgrant"),
                ),
            ],
        },
    ]
