"use client"

import * as React from "react"
import gsap from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { useGSAP } from "@gsap/react"
import { GapStructure } from "./gap-structure"

gsap.registerPlugin(ScrollTrigger)

export function GapSection() {
  const containerRef = React.useRef<HTMLDivElement>(null)

  useGSAP(() => {
    if (!containerRef.current) return

    const revealItems = gsap.utils.toArray<HTMLElement>(".gap-reveal")

    revealItems.forEach((item, index) => {
      gsap.fromTo(
        item,
        { opacity: 0, y: 24, filter: "blur(8px)" },
        {
          opacity: 1,
          y: 0,
          filter: "blur(0px)",
          duration: 0.9,
          delay: index * 0.1,
          ease: "power2.out",
          scrollTrigger: {
            trigger: item,
            start: "top 92%",
            once: true,
          }
        }
      )
    })
  }, { scope: containerRef })

  return (
    <section ref={containerRef} data-analytics-section="home_gap" className="flex w-full justify-center overflow-hidden bg-background py-8 sm:py-16">
      <div className="flex w-full max-w-[1100px] flex-col gap-8 lg:gap-12 px-6">
        <div className="gap-reveal mx-auto flex w-full max-w-[760px] flex-col items-center gap-4 text-center">
          <p className="text-[14px] font-mono font-bold tracking-[0.25em] text-[#8e8e8e] uppercase">
            The Gap
          </p>
          <h2
            className="text-4xl leading-[1.15] font-bold tracking-tight text-[#252525] sm:text-[38px] lg:text-[42px]"
            style={{ fontFamily: "var(--font-heading, serif)" }}
          >
            Every confused click is revenue walking out the door.
          </h2>
        </div>

        <div className="flex w-full flex-col gap-10 lg:grid lg:grid-cols-[524px_minmax(0,1fr)] lg:items-center lg:gap-12">
          <div className="gap-reveal w-full">
            <GapStructure />
          </div>

          <div className="flex flex-col justify-center">
            <div
              className="max-w-[480px] space-y-6 text-[15px] leading-relaxed text-zinc-500 font-medium"
              style={{ fontFamily: '"Inter", sans-serif' }}
            >
              <p className="gap-reveal">
                B2B products rarely lose accounts to a better competitor. They lose them in the
                weeks after the contract is signed: setup takes longer than expected, some users
                never get past the first few screens, and the dashboard&apos;s best answers stay
                hard to find. None of it shows up as a complaint. It shows up at renewal.
              </p>
              <p className="gap-reveal">
                We redesign onboarding and dashboards around adoption, turning cluttered setups
                into clear routes so every team reaches value faster. Your product stops being a
                tool they bought and becomes a verb they use.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

