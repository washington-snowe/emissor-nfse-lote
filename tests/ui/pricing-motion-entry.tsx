import { createRoot } from "react-dom/client";
import { LandingPricing } from "../../src/components/landing-pricing";
import { LandingMotion } from "../../src/components/landing-motion";

createRoot(document.getElementById("root")!).render(
  <div className="landing" data-landing-motion><LandingMotion /><LandingPricing /></div>,
);
