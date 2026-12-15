import { FAQ, FAQItem } from '@/components/FAQ';
import MarketingHeader from '@/components/marketing/MarketingHeader';
import MarketingFooter from '@/components/marketing/MarketingFooter';
import { PlanSection } from '@/components/marketing/plans/PlanSection';
import { usePricing } from '@/lib/pricing';

// True inside the App Store build (WKWebView host injects the flag); false
// in a regular browser. Used to swap external donation/sponsor links for
// neutral repo links — Apple Review flagged the former as 3.1.1 tipping.
const isInAppStoreBuild = typeof window !== 'undefined' && !!(window as any).isHomecastApp;

const Plans = () => {
  const pricing = usePricing();

  // While native (StoreKit) prices are loading inside the App Store WKWebView,
  // render nothing rather than fall back to web prices. Anti-steering: don't
  // show the lower web price even momentarily inside the App Store build.
  if (!pricing) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-sm text-muted-foreground">Loading plans…</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background relative">
      {/* Page-level background for hero - extends above fold for elastic scroll */}
      <div className="absolute inset-x-0 top-0 h-[800px] -mt-[200px] pt-[200px] overflow-hidden">
        <img
          src="/backgrounds/colourful_clouds.webp"
          alt=""
          className="w-full h-full object-cover opacity-15 dark:opacity-10"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-background/80 via-transparent to-background" />
      </div>

      <MarketingHeader />

      <main className="pt-16">
        {/* The plans */}
        <section className="w-full pt-10 pb-24 px-6 relative">
          <div className="relative mx-auto max-w-6xl">
            <h1 className="text-center text-4xl font-bold mb-12">Plans</h1>

            <PlanSection pricing={pricing} />
          </div>
        </section>

        {/* FAQ — the one on the site. It took over the questions people need
            answered before choosing from the How it Works page when that went. */}
        <section className="w-full py-16 px-6">
          <div className="mx-auto max-w-3xl">
            <FAQ title="Questions">
              <FAQItem question="Do I need a Mac?">
                Not if you choose Standard. We connect to your Apple Home for you, and you need an
                Apple TV or HomePod at home. On Basic and Community, Homecast runs on your own Mac,
                which has to stay switched on.
              </FAQItem>
              <FAQItem question="What counts as an accessory?">
                Each accessory in Apple Home counts as one, such as a light bulb, thermostat, lock or sensor.
                A bridge like a Hue Bridge doesn't count, but the accessories connected to it do.
                A group of accessories counts as one.
              </FAQItem>
              <FAQItem question="Will this change my Apple Home?">
                No. The Apple Home app, Siri and your automations keep working exactly as they do now.
              </FAQItem>
              <FAQItem question="What do I pay for on Standard if Homecast runs on my own Mac?">
                Unlimited accessories, no ads and a larger Agent allowance. Standard includes
                5× the daily allowance of Basic and over 3× the monthly allowance.
                You can also move a home to our cloud relay
                at any time, at no extra cost.
              </FAQItem>
              <FAQItem question="How many homes can I put on the cloud relay?">
                The number of homes on our cloud relays is limited and subject to fair use. Homes
                on your own Mac aren't limited. If you need more cloud relay homes, email{' '}
                <a href="mailto:rob@homecast.cloud" className="underline underline-offset-2">rob@homecast.cloud</a>{' '}
                and we'll add them when there's room.
              </FAQItem>
              <FAQItem question="Is my home's data safe?">
                Yes. Every connection is encrypted, and you can sign any device out at any time.
                Shared links can have a passcode and an expiry date. We only store what your accessories
                are doing if you turn on History, and you can delete it whenever you like.
              </FAQItem>
              <FAQItem question="How is this different from Homebridge?">
                Homebridge adds accessories to Apple Home that don't support it. Homecast takes what is
                already in Apple Home to Android, Windows, the web, APIs and AI assistants.
                The two work together.
              </FAQItem>
              <FAQItem question="Do cameras work?">
                On the cloud relay, camera and doorbell tiles show a still picture and open to a live view,
                without sound. On your own Mac they show status only. HomeKit Secure Video keeps working
                through Apple Home as usual.
              </FAQItem>
              <FAQItem question="Do people I share with need to pay?">
                No. Only the person whose home it is needs a plan.
              </FAQItem>
              <FAQItem question="Does Basic have ads?">
                Yes. Basic shows ads and Smart Deals, which are price alerts for your accessories.
                Standard has no ads and lets you turn Smart Deals off.
              </FAQItem>
              <FAQItem question="Can I change plan later?">
                Yes. You can upgrade or cancel at any time, and the change takes effect at your next billing date.
              </FAQItem>
              <FAQItem question="What is the Community Edition?">
                A free version that runs entirely on your home network, with unlimited accessories,
                no account and no Homecast servers. To use it away from home you set up Tailscale,
                Cloudflare Tunnel or similar yourself.
              </FAQItem>
              <FAQItem question="Why is the Community Edition on the App Store?">
                Apple only lets App Store apps use Apple Home, so there is no other way to offer it.
              </FAQItem>
              <FAQItem question="Where is the source code?">
                Homecast Community is open source under the MIT licence. You can read it and report
                problems on{' '}
                <a href="https://github.com/parob/homecast" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">GitHub</a>.
              </FAQItem>
              {!isInAppStoreBuild && (
                <FAQItem question="Can I donate to support Homecast?">
                  Yes. If you find the Community Edition useful, you can{' '}
                  <a href="https://github.com/sponsors/parob" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">sponsor us on GitHub</a>.
                </FAQItem>
              )}
            </FAQ>
            <div className="mt-10 text-center">
              <p className="text-sm text-muted-foreground mb-4">Have more questions?</p>
              <a
                href="https://docs.homecast.cloud"
                className="text-sm font-medium text-primary hover:underline"
              >
                Read the docs →
              </a>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
};

export default Plans;
