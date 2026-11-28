from django import forms

from .models import TransportCompany


class TransportCompanyForm(forms.ModelForm):
    class Meta:
        model = TransportCompany
        # Never expose the staff-managed business identity link in a generic form.
        fields = [
            "name",
            "english_name",
            "logo",
            "cover_image",
            "national_id",
            "registration_number",
            "description",
            "transport_types",
            "vehicle_types",
            "service_provinces",
            "origin_countries",
            "destination_countries",
            "fleet_capacity",
            "tracking_available",
            "insurance_available",
            "customs_services",
            "country",
            "province",
            "city",
            "address",
            "phone",
            "mobile",
            "email",
            "website",
            "whatsapp",
            "telegram",
            "instagram",
        ]
