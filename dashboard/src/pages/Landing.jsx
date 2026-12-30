import Navbar from '../components/landing/Navbar';
import Hero from '../components/landing/Hero';
import Features from '../components/landing/Features';
import HowItWorks from '../components/landing/HowItWorks';
import Security from '../components/landing/Security';
import ProductPreview from '../components/landing/ProductPreview';
import FinalCTA from '../components/landing/FinalCTA';
import Footer from '../components/landing/Footer';
import '../landing.css';

export default function Landing() {
  return (
    <div className="landing">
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
