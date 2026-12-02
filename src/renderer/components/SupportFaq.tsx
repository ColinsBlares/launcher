import { ChevronDown } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import type { supportFaqItems } from "../data/support-faq";

type SupportFaqItem = (typeof supportFaqItems)[number];

type SupportFaqProps = {
  items: readonly SupportFaqItem[];
  openIndex: number | null;
  setOpenIndex: Dispatch<SetStateAction<number | null>>;
};

export function SupportFaq({ items, openIndex, setOpenIndex }: SupportFaqProps) {
  return (
    <>
      {items.map((item, index) => (
        <div className={`support-faq-item ${openIndex === index ? "expanded" : ""}`} key={item.q}>
          <button
            className="support-faq-question"
            onClick={() => setOpenIndex(openIndex === index ? null : index)}
            aria-expanded={openIndex === index}
          >
            <span>{item.q}</span>
            <ChevronDown size={17} />
          </button>
          {openIndex === index && <p className="support-faq-answer">{item.a}</p>}
        </div>
      ))}
    </>
  );
}
