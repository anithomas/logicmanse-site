// FAQ structured data (schema.org FAQPage) for a page's questions, so
// search engines and AI assistants can read and quote the answers.
export const faqJsonLd = (faq?: { q: string; a: string }[]) =>
  faq?.length
    ? {
        '@type': 'FAQPage',
        mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
      }
    : null;
