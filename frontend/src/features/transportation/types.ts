export type TransportMode = {
  code: string
  name_fa: string
  name_en: string
  company_count?: number
}

export type TransportPlace = {
  slug?: string
  name_fa: string
  id?: number
  iso2?: string
}

export type TransportCompanyCard = {
  id: string
  slug: string
  name: string
  english_name?: string
  logo: string | null
  cover_image: string | null
  description: string
  province: TransportPlace | null
  city: TransportPlace | null
  transport_types: Array<
    Pick<TransportMode, 'code' | 'name_fa'> & Partial<Pick<TransportMode, 'name_en'>>
  >
  tracking_available: boolean | null
  insurance_available: boolean | null
  customs_services: boolean | null
  is_verified: boolean
  fleet_capacity?: string
}

export type TransportCompanyImage = {
  id: string
  image: string
  alt_text: string
  sort_order: number
}

export type TransportCompanyDetail = TransportCompanyCard & {
  inquiry_available?: boolean
  gallery_images?: TransportCompanyImage[]
  vehicle_types: Array<{ slug: string; name_fa: string; name_en: string }>
  service_provinces: Array<{ slug: string; name_fa: string }>
  origin_countries: Array<{ name_fa: string; iso2: string }>
  destination_countries: Array<{ name_fa: string; iso2: string }>
  address: string
  phone: string
  mobile: string
  email: string
  website: string
  whatsapp: string
  telegram: string
  instagram: string
}

export type TransportCompanyPage = {
  items: TransportCompanyCard[]
  count: number
}
