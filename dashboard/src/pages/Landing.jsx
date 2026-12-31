import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import Navbar from '../components/landing/Navbar';
import Hero from '../components/landing/Hero';
import Features from '../components/landing/Features';
import HowItWorks from '../components/landing/HowItWorks';
import Security from '../components/landing/Security';
import ProductPreview from '../components/landing/ProductPreview';
import FinalCTA from '../components/landing/FinalCTA';
import Footer from '../components/landing/Footer';
import BgFX from '../components/landing/BgFX';
import '../landing.css';

export default function Landing() {
  const location = useLocation();

  useEffect(() => {
    const id = location.hash.replace(/^#/, '');
    if (!id) return undefined;
    const sec = document.getElementById(id);
    if (!sec) return undefined;
    const target = sec.querySelector('.lp-sec-head') || sec;
    const raf = requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(raf);
  }, [location.hash]);

  return (
    <div className="landing">
      <BgFX />
      <Navbar />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <Security />
        <ProductPreview />
        <FinalCTA />
      </main>
      <Footer />
    </div>
  );
}
