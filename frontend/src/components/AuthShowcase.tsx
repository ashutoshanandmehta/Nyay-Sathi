import { useState } from 'react'
import { Check, FileText, House, Scale, Shield } from 'lucide-react'
import type { Language } from '../types'
import shop from '../assets/prototype-shop.svg'
import family from '../assets/prototype-family.svg'

export const LOGIN_SHOWCASE_COPY = {
  en: {
    tagline: 'Your Legal Companion', title: 'Legal problem? Tension mat lo, Nyay Sathi se poochho.',
    subtitle: 'Your pocket companion for Indian law.', languages: 'Ask naturally: Hindi • English • Hinglish',
    family: 'Understand your next step, together', topics: ['Consumer Fraud & Refunds', 'Shop & Small Business', 'Tenant & Landlord Issues', 'Police & FIR Queries'],
    questions: ['The seller won’t take back a defective product. What can I do?', 'What records should I keep for my shop?', 'How should I prepare for a rental dispute?', 'How do I organise the facts for a police complaint?'],
    reply: 'Keep your records and any replies together. Confirm the key dates and the outcome you want. Review your options and draft before taking action.',
    preview: 'Illustrative preview', draft: 'Prepare a draft to review', ask: 'Ask in your own words', helps: 'What Nyay Sathi Helps You With',
    titles: ['Consumer Disputes', 'Tenant & Property', 'Police & Legal Queries', 'Portals & Forms'],
    descriptions: ['Purchases, refunds and complaint preparation.', 'Rental records, deposits and next steps.', 'Understand procedures and organise the facts.', 'Find channels and prepare editable drafts.'],
    disclosure: 'AI-assisted legal information. For legal advice about your situation, speak to a lawyer.',
  },
  hi: {
    tagline: 'आपका कानूनी साथी', title: 'कानूनी परेशानी? चिंता मत कीजिए, न्याय साथी से पूछिए।',
    subtitle: 'भारतीय कानून की जानकारी, आपकी भाषा में।', languages: 'अपनी भाषा में पूछें: हिन्दी • English • Hinglish',
    family: 'मिलकर अगला कदम समझें', topics: ['खरीदारी और रिफंड', 'दुकान और छोटा व्यवसाय', 'किरायेदार और मकान मालिक', 'पुलिस और FIR के सवाल'],
    questions: ['दुकानदार खराब सामान वापस नहीं ले रहा, क्या करें?', 'दुकान के कौन से रिकॉर्ड सँभालकर रखें?', 'किराये के विवाद की तैयारी कैसे करें?', 'पुलिस शिकायत के लिए तथ्य कैसे लिखें?'],
    reply: 'अपने रिकॉर्ड और मिले हुए जवाब एक जगह रखें। जरूरी तारीखें और अपनी माँग स्पष्ट करें। कोई कदम उठाने से पहले विकल्प और मसौदा जाँचें।',
    preview: 'उदाहरण', draft: 'जाँचने के लिए मसौदा तैयार करें', ask: 'अपने शब्दों में पूछें', helps: 'न्याय साथी किस बारे में मदद करता है',
    titles: ['उपभोक्ता विवाद', 'किराया और संपत्ति', 'पुलिस और कानूनी सवाल', 'पोर्टल और फॉर्म'],
    descriptions: ['खरीदारी, रिफंड और शिकायत की तैयारी।', 'किराये के रिकॉर्ड, जमा राशि और अगले कदम।', 'प्रक्रिया समझें और तथ्य एक जगह रखें।', 'सही माध्यम खोजें और मसौदा तैयार करें।'],
    disclosure: 'AI की सहायता से कानूनी जानकारी। अपनी स्थिति पर सलाह के लिए वकील से बात करें।',
  },
  hinglish: {
    tagline: 'Aapka Kanooni Saathi', title: 'Legal problem? Tension mat lo, Nyay Sathi se poochho.',
    subtitle: 'Indian law samajhne mein aapka saathi.', languages: 'Apni bhasha mein poochhein: Hindi • English • Hinglish',
    family: 'Agla kadam, saath milkar samjhein', topics: ['Shopping aur Refund', 'Dukaan aur Chhota Business', 'Kirayedar aur Makaan Malik', 'Police aur FIR ke Sawaal'],
    questions: ['Dukaandar kharab samaan wapas nahi le raha, kya karein?', 'Dukaan ke kaunse records sambhal kar rakhein?', 'Rental dispute ki taiyari kaise karein?', 'Police complaint ke facts kaise likhein?'],
    reply: 'Records aur mile hue replies ek jagah rakhein. Zaroori dates aur apni maang clear karein. Koi kadam lene se pehle options aur draft check karein.',
    preview: 'Sirf udaharan', draft: 'Review karne ke liye draft taiyar karein', ask: 'Apne shabdon mein poochhein', helps: 'Nyay Sathi kis baare mein madad karta hai',
    titles: ['Consumer Disputes', 'Kiraya aur Property', 'Police aur Legal Sawaal', 'Portals aur Forms'],
    descriptions: ['Shopping, refund aur complaint ki taiyari.', 'Rental records, deposit aur agle kadam.', 'Process samjhein aur facts ek jagah rakhein.', 'Sahi channel aur editable drafts taiyar karein.'],
    disclosure: 'AI ki madad se kanooni jaankari. Apni situation par salah ke liye wakeel se baat karein.',
  },
}

const topicIcons = [Scale, House, Shield, FileText]

export default function AuthShowcase({ language }: { language: Language }) {
  const copy = LOGIN_SHOWCASE_COPY[language]
  const [scenario, setScenario] = useState(0)
  const topic = (index: number) => <button type="button" className="ns-prototype-chip" aria-pressed={scenario === index}
    onClick={() => setScenario(index)}><Check size={14} aria-hidden="true" />{copy.topics[index]}</button>
  return <section className="ns-auth-intro" aria-labelledby="auth-service-heading">
    <div className="ns-prototype-hero"><h1 id="auth-service-heading">{copy.title}</h1><p>{copy.subtitle}</p></div>
    <div className="ns-prototype-stage">
      <div className="ns-prototype-column">
        <div className="liquid-card ns-prototype-persona"><img src={shop} alt=""/><p>{copy.languages}</p></div>
        {topic(0)}{topic(1)}
      </div>
      <div className="ns-prototype-phone liquid-card" aria-live="polite">
        <div className="ns-prototype-speaker" />
        <p className="ns-prototype-query" key={scenario}>“{copy.questions[scenario]}”</p>
        <div className="ns-prototype-phone-title"><strong>● Nyay Sathi</strong><span>{copy.preview}</span></div>
        <div className="ns-prototype-reply"><p>{copy.reply}</p><div>{copy.draft}<span aria-hidden="true">→</span></div></div>
        <div className="ns-prototype-ask">{copy.ask}</div>
      </div>
      <div className="ns-prototype-column">
        {topic(2)}{topic(3)}
        <div className="liquid-card ns-prototype-persona"><img src={family} alt=""/><p>{copy.family}</p></div>
      </div>
    </div>
    <section className="ns-prototype-help liquid-card" aria-labelledby="auth-help-heading">
      <h2 id="auth-help-heading">{copy.helps}</h2>
      <div>{copy.titles.map((title, i) => {
        const Icon = topicIcons[i]
        return <article key={title}><h3><Icon size={18} aria-hidden="true"/>{title}</h3><p>{copy.descriptions[i]}</p></article>
      })}</div>
    </section>
    <p className="ns-auth-disclosure">{copy.disclosure}</p>
  </section>
}
