import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { readAnalyticsConsent, setAnalyticsConsent, startAnalytics, trackPage, trackingAvailable } from './analytics'

export function AnalyticsManager() {
  const { pathname } = useLocation()
  const [choice, setChoice] = useState(readAnalyticsConsent)
  useEffect(() => { startAnalytics(); trackPage(pathname) }, [pathname, choice])
  if (!trackingAvailable || choice) return null
  return (
    <aside role="dialog" aria-label="تنظیمات حریم خصوصی" className="analytics-consent" dir="rtl">
      <p>برای سنجش بازدیدهای عمومی، اجازه استفاده از ابزار آمار گوگل را می‌دهید؟</p>
      <button type="button" onClick={() => { setAnalyticsConsent(true); setChoice('granted') }}>می‌پذیرم</button>
      <button type="button" onClick={() => { setAnalyticsConsent(false); setChoice('denied') }}>نمی‌پذیرم</button>
    </aside>
  )
}
