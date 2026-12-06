import { siteUrl } from "@/config/site";
import type { Metadata } from "next";
import { CustomerReviews } from "@/components/CustomerReviews";
import { ScrollReveal } from "@/components/ScrollReveal";
export const metadata: Metadata = {
 title: "Customer Reviews",
 description: "Read approved customer experiences and share your Theekzu Mobile experience. Browse reviews and customer photos from our community in Sri Lanka.",
 alternates: {canonical:siteUrl("/reviews")},
 openGraph: {title:"Customer Reviews | Theekzu Mobile",description:"Real customer experiences with Theekzu Mobile.",url:siteUrl("/reviews"),siteName:"Theekzu Mobile"},
 twitter: {card:"summary_large_image",title:"Customer Reviews | Theekzu Mobile",description:"Read customer experiences with Theekzu Mobile in Sri Lanka.",images:[siteUrl("/brand-logo.png")]},
};
export default function ReviewsPage() {
 return (
  <div className="reviews-page py-8 sm:py-12">
   <ScrollReveal>
    <header className="container-custom mb-8 text-center">
     <p className="text-xs uppercase tracking-widest text-neutral-500 font-semibold mb-3">The Theekzu community</p>
     <h1 className="text-3xl sm:text-5xl font-black tracking-tight">Customer Reviews</h1>
     <p className="mt-4 text-sm text-neutral-600">Explore our customers’ stories. Share your own experience.</p>
    </header>
   </ScrollReveal>
   <CustomerReviews />
  </div>
 );
}
