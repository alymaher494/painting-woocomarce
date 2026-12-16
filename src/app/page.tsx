"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, HelpCircle, ChevronDown, Check, Star, ShieldCheck, Sparkles } from "lucide-react";
import gsap from "gsap";
import Logo from "@/components/Logo";
import { getHomepageSettings, getWooCategories } from "@/lib/api";

const DEFAULT_HERO_SLIDES = [
  "/hero1.webp",
  "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1600&auto=format&fit=crop&q=80",
  "https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=1600&auto=format&fit=crop&q=80"
];

const DEFAULT_CATEGORIES = [
  { title: "Aufkleber", slug: "aufkleber", image: "https://images.unsplash.com/photo-1572375992501-4b0892d50c69?w=800&auto=format&fit=crop&q=70" },
  { title: "Fertige Aufkleber", slug: "fertige-aufkleber", image: "https://images.unsplash.com/photo-1634157703702-3c124b455499?w=800&auto=format&fit=crop&q=70" },
  { title: "Plattendruck & Schilder", slug: "plattendruck-schilder", image: "https://images.unsplash.com/photo-1563291074-2bf8677ac0e5?w=800&auto=format&fit=crop&q=70" },
  { title: "Poster", slug: "poster", image: "https://images.unsplash.com/photo-1561070791-2526d30994b5?w=800&auto=format&fit=crop&q=70" }
];

export default function Home() {
  const pageRef = useRef<HTMLDivElement>(null);
  
  // State for FAQ Accordion
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  // States for live CMS content
  const [heroTitle, setHeroTitle] = useState("Premium Druck & Design für Ihren Erfolg");
  const [heroDescription, setHeroDescription] = useState("Wir bringen Ihre Ideen gross raus. Von hochwertigen Aufklebern bis zum kompletten Corporate Design.");
  const [heroSlides, setHeroSlides] = useState(DEFAULT_HERO_SLIDES);
  const [homeCategories, setHomeCategories] = useState<{ title: string; slug: string; image?: string }[]>(DEFAULT_CATEGORIES);

  // State for Hero Background Slides
  const [currentSlide, setCurrentSlide] = useState(0);

  useEffect(() => {
    async function loadCMSData() {
      const settings = await getHomepageSettings();
      if (settings) {
        if (settings.heroTitle) setHeroTitle(settings.heroTitle);
        if (settings.heroDescription) setHeroDescription(settings.heroDescription);
        if (settings.heroSlides && settings.heroSlides.length > 0) {
          setHeroSlides(settings.heroSlides.map((s: any) => s.mediaItemUrl));
        }
      }

      const wooCats = await getWooCategories();
      if (wooCats && wooCats.length > 0) {
        setHomeCategories(
          wooCats.map((c: any) => ({
            title: c.name,
            slug: c.slug,
            image: c.image?.sourceUrl || undefined,
          }))
        );
      }
    }
    loadCMSData();
  }, []);

  useEffect(() => {
    const slideTimer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % heroSlides.length);
    }, 4500);
    return () => clearInterval(slideTimer);
  }, [heroSlides]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".process-step", {
        opacity: 0,
        y: 20,
        duration: 0.6,
        stagger: 0.15,
        ease: "power1.out"
      });
    }, pageRef);
    return () => ctx.revert();
  }, []);

  const faqs = [
    {
      q: "Welche Dateiformate werden für den Druck akzeptiert?",
      a: "Wir akzeptieren druckfertige PDF-Dateien (PDF/X-1a oder PDF/X-4), hochauflösende JPGs und PNGs. Bitte betten Sie alle Schriften ein oder konvertieren Sie sie in Pfade."
    },
    {
      q: "Wie lange dauern Produktion und Versand?",
      a: "Die Standardproduktion dauert 3-4 Werktage. Mit unserem Express-Zustellservice (24h/48h) können Bestellungen, die vor 10:00 Uhr eingehen, bereits am nächsten Werktag geliefert werden."
    },
    {
      q: "Gibt es einen Datencheck, bevor gedruckt wird?",
      a: "Ja, wir bieten standardmäßig einen automatisierten Basis-Datencheck an. Optional können Sie die manuelle Profi-Datenprüfung buchen, bei der unsere Grafiker Auflösung, Farbraum (CMYK) und Beschnitt genau prüfen."
    },
    {
      q: "Kann ich auch individuelle Maße oder Formate bestellen?",
      a: "Selbstverständlich! Über unseren Live-Produktkonfigurator können Sie zentimetergenaue Maße eingeben. Die Preise werden in Echtzeit berechnet."
    }
  ];

  // Custom CMYK floral printing icon matching the logo reference
  const LogoEmblem = () => (
    <Logo className="w-16 h-16 mx-auto mb-4" />
  );

  return (
    <div ref={pageRef} className="flex flex-col gap-20 bg-[#f8f9fa] text-[#191c1d]">
      
      {/* 1. Hero Section */}
      <section className="relative h-[300px] md:h-[350px] w-full flex items-center justify-center overflow-visible">
        {/* Background Slideshow */}
        <div className="absolute inset-0 z-0">
          {heroSlides.map((slide, index) => (
            <div
              key={index}
              className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${
                index === currentSlide ? "opacity-100" : "opacity-0"
              }`}
            >
              <img
                src={slide}
                alt={`Slide ${index + 1}`}
                className="w-full h-full object-cover object-center"
              />
            </div>
          ))}
          {/* Very light overlay just to blend with page theme */}
          <div className="absolute inset-0 bg-black/10 z-10" />
        </div>

        {/* Process Section - absolutely positioned at bottom of hero */}
        <div className="absolute bottom-0 left-0 right-0 z-20 translate-y-1/2">
          <div className="max-w-[1400px] mx-auto w-full px-4 md:px-8">
            <div className="grid grid-cols-3 lg:grid-cols-[2fr_40px_2fr_40px_2fr] items-center gap-3 lg:gap-0 bg-white border border-[#e7e8e9] rounded-2xl p-4 lg:p-8 shadow-sm">
              {/* Step 1 */}
              <div className="process-step text-center flex flex-col items-center gap-3">
                <div className="w-12 h-12 md:w-16 md:h-16 rounded-full border border-primary/20 bg-primary/5 flex items-center justify-center text-primary">
                  <Logo className="w-5 h-5 md:w-6 md:h-6" />
                </div>
                <h3 className="text-base md:text-lg font-bold text-foreground">1. Produkt wählen</h3>
              </div>

              {/* Arrow 1 */}
              <div className="hidden lg:flex items-center justify-center w-[40px]">
                <ArrowRight className="w-5 h-5 text-primary-light" />
              </div>

              {/* Step 2 */}
              <div className="process-step text-center flex flex-col items-center gap-3">
                <div className="w-12 h-12 md:w-16 md:h-16 rounded-full border border-secondary/20 bg-secondary/5 flex items-center justify-center text-secondary">
                  <Sparkles className="w-5 h-5 md:w-6 md:h-6" />
                </div>
                <h3 className="text-base md:text-lg font-bold text-foreground">2. Daten & Upload</h3>
              </div>

              {/* Arrow 2 */}
              <div className="hidden lg:flex items-center justify-center w-[40px]">
                <ArrowRight className="w-5 h-5 text-primary-light" />
              </div>

              {/* Step 3 */}
              <div className="process-step text-center flex flex-col items-center gap-3">
                <div className="w-12 h-12 md:w-16 md:h-16 rounded-full border border-primary/20 bg-primary/5 flex items-center justify-center text-primary">
                  <ShieldCheck className="w-5 h-5 md:w-6 md:h-6" />
                </div>
                <h3 className="text-base md:text-lg font-bold text-foreground">3. Druck & Versand</h3>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Categories Section (moved up after hero overlap) */}
      <section className="max-w-[1400px] mx-auto w-full px-4 md:px-8 pt-16 md:pt-20">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          {homeCategories.map((cat, i) => (
            <Link
              key={cat.slug || i}
              href={`/categories/${cat.slug}`}
              className="group relative overflow-hidden rounded-2xl border border-[#e7e8e9] bg-white shadow-sm hover:border-primary hover:shadow-md transition-all aspect-[4/5] flex flex-col"
            >
              <div className="relative flex-1 overflow-hidden bg-[#f3f4f5]">
                {cat.image ? (
                  <img
                    src={cat.image}
                    alt={cat.title}
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <LogoEmblem />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />
              </div>
              <div className="p-4 md:p-5 text-center bg-white">
                <h3 className="text-sm md:text-base font-extrabold text-foreground group-hover:text-primary transition-colors">
                  {cat.title}
                </h3>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 4. Testimonials (Customer Reviews) */}
      <section className="bg-primary/5 border-y border-[#e7e8e9] py-16">
        <div className="max-w-[1400px] mx-auto px-4 md:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-black text-foreground">
              Das sagen unsere <span className="text-secondary">Kunden</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[1, 2, 3].map((item) => (
              <div key={item} className="bg-white border border-[#e7e8e9] p-8 rounded-2xl shadow-sm flex flex-col gap-4">
                <div className="flex gap-1 text-amber-500">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className="w-4 h-4 fill-current" />
                  ))}
                </div>
                <h4 className="font-bold text-foreground text-sm">"Top Qualität und extrem schnell!"</h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  "Die Aufkleber sind genau so geworden, wie ich es mir vorgestellt habe. Sehr scharfe Druckkonturen, schnelle Lieferung. Gerne wieder!"
                </p>
                <span className="text-xs font-bold text-slate-700 block mt-2">Markus T. - Agentur XYZ</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. B2B Ribbon Section */}
      <section className="bg-[#151b29] text-white py-16 text-center">
        <div className="max-w-2xl mx-auto px-4 flex flex-col gap-6">
          <h2 className="text-3xl font-black text-primary-light">
            Große Stückzahlen & B2B Anfragen
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            Ob Sondermaße, exklusives Material oder Großbestellungen – wir erstellen Ihnen ein maßgeschneidertes Angebot.
          </p>
          <Link
            href="/products"
            className="w-fit mx-auto px-8 py-3 rounded-full bg-secondary hover:bg-secondary-light text-white font-bold text-xs uppercase tracking-wider"
          >
            Jetzt Angebot anfordern
          </Link>
        </div>
      </section>

      {/* 6. Scrolling Ribbon Banners (Marquees) */}
      <section className="py-24 overflow-hidden bg-white relative flex flex-col justify-center items-center min-h-[400px]">
        <div className="absolute inset-0 bg-slate-50/50 -z-10"></div>
        <div className="relative w-full py-10 flex flex-col items-center justify-center gap-0 overflow-hidden">
          {/* Green Banner (Scroll Left) */}
          <div className="w-[110%] -rotate-3 bg-primary py-4 md:py-6 shadow-lg relative z-10">
            <div className="flex animate-marquee-left whitespace-nowrap items-center">
              {[...Array(6)].map((_, i) => (
                <span key={i} className="text-white font-black text-2xl md:text-4xl uppercase tracking-widest flex items-center">
                  Germany ❀ Höchste Qualität ❀ Kostenloser Versand ❀ Made in Germany <Logo className="h-10 md:h-16 w-auto ml-10 md:ml-16 mr-14 md:mr-24 brightness-0 invert" />
                </span>
              ))}
            </div>
          </div>

          {/* Magenta Banner (Scroll Right) */}
          <div className="w-[110%] rotate-3 bg-secondary py-4 md:py-6 shadow-xl relative z-20 -mt-6 md:-mt-8 border-t-4 border-white/20">
            <div className="flex animate-marquee-right whitespace-nowrap items-center">
              {[...Array(6)].map((_, i) => (
                <span key={i} className="text-white font-black text-2xl md:text-4xl uppercase tracking-widest flex items-center">
                  Schnelle Produktion ❀ Individuelles Design ❀ CMYK Druckqualität <Logo className="h-10 md:h-16 w-auto ml-10 md:ml-16 mr-14 md:mr-24 brightness-0 invert" />
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 7. FAQs Section */}
      <section className="max-w-[800px] mx-auto w-full px-4 md:px-8 pb-16">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-black text-foreground">
            Häufig gestellte <span className="text-secondary">Fragen</span>
          </h2>
          <p className="text-xs text-slate-500 mt-2">Erfahren Sie mehr über die wichtigsten Fragen rund um Ihre Bestellung.</p>
        </div>

        <div className="flex flex-col gap-4">
          {faqs.map((faq, i) => (
            <div key={i} className="bg-white border border-[#e7e8e9] rounded-xl overflow-hidden shadow-sm">
              <button
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
                className="w-full flex items-center justify-between p-5 text-left font-bold text-sm text-foreground hover:bg-[#f3f4f5] transition-colors cursor-pointer"
              >
                <span>{faq.q}</span>
                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${openFaq === i ? 'rotate-180' : ''}`} />
              </button>
              {openFaq === i && (
                <div className="p-5 border-t border-[#e7e8e9] text-xs text-slate-500 leading-relaxed bg-[#f8f9fa]">
                  {faq.a}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

    </div>
  );
}
