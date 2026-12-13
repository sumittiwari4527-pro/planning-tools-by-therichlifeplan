export const SHORTS_FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Why are my YouTube Shorts not getting views?",
    a: "Most Shorts stall because the first viewers swipe away. YouTube tests a new Short with a small group and shows it to more people only when they keep watching. Shorts that give a stranger one specific, useful thing in the first seconds tend to get past that first group; Shorts about you, sales, or requests for support usually don't.",
  },
  {
    q: "Why do my Shorts get stuck at 1,000 views (or under 100)?",
    a: "The number where Shorts stall differs by channel, but the cause is usually the same: the Short isn't holding the first audience it's shown to. This checker shows your channel's normal (median views) and whether one kind of Short reliably beats it, so you know what to make more of.",
  },
  {
    q: "Does posting time, length or hashtags matter for Shorts?",
    a: "Test it on your own data before believing it. In TheRichLifePlan's 83 Shorts, hashtags were on both the best and worst Shorts, posting daily didn't beat the channel's normal, and shorter Shorts only looked better because they were also a different format. What the Short gave the viewer mattered far more.",
  },
  {
    q: "How do I find my Shorts views in YouTube Studio?",
    a: "Open YouTube Studio, choose Content in the left menu, then the Shorts tab. Each Short is listed with its views. Copy the title and views of your last 20 to 30 Shorts, skipping any less than a week old, and paste them into the checker.",
  },
  {
    q: "What does 'median views' mean and why not the average?",
    a: "The median is the middle value when your Shorts are sorted by views. One viral Short can pull an average way up, but it barely moves the median, so the median is a much better picture of what a normal Short does on your channel.",
  },
  {
    q: "Is this Shorts checker free, and is my data private?",
    a: "Yes, it's free with no sign-up and no YouTube login. Everything you paste is processed in your browser and is not sent to or stored by RichLifeTools.",
  },
];

export const shortsCheckerJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebApplication",
      name: "YouTube Shorts Checker",
      url: "https://richlifetools.com/tools/youtube-shorts-checker",
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      description:
        "A free tool that shows why your YouTube Shorts get stuck at low views: your channel's median views, whether useful Shorts beat personal or promo Shorts, and what to make more of.",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      creator: { "@type": "Organization", name: "TheRichLifePlan", url: "https://www.youtube.com/@therichlifeplan" },
      featureList: [
        "Paste Shorts titles and views from YouTube Studio",
        "Channel median views (your normal)",
        "Useful vs. personal Shorts comparison",
        "Share of views by type of Short",
        "Download results as CSV",
        "Runs in your browser; nothing is uploaded",
      ],
    },
    {
      "@type": "VideoObject",
      name: "Why Your Shorts Get Stuck Under 1K Views (I Analysed All 85 of Mine)",
      description:
        "I analysed all 85 of my YouTube Shorts to find why most get stuck under 1,000 views, and tested posting time, length, hashtags and posting daily on real data.",
      thumbnailUrl: ["https://i.ytimg.com/vi/i6mmE3hJtlA/maxresdefault.jpg", "https://richlifetools.com/images/shorts-checker/shorts-stuck-og.jpg"],
      uploadDate: "2026-12-13",
      duration: "PT5M13S",
      contentUrl: "https://www.youtube.com/watch?v=i6mmE3hJtlA",
      embedUrl: "https://www.youtube-nocookie.com/embed/i6mmE3hJtlA",
      publisher: { "@type": "Organization", name: "TheRichLifePlan", url: "https://www.youtube.com/@therichlifeplan" },
    },
    {
      "@type": "HowTo",
      name: "How to check why your YouTube Shorts are stuck",
      totalTime: "PT10M",
      step: [
        { "@type": "HowToStep", name: "Open YouTube Studio", text: "Go to Content, then the Shorts tab." },
        { "@type": "HowToStep", name: "Copy your Shorts", text: "Copy the title and views of your last 20 to 30 Shorts. Skip any less than a week old." },
        { "@type": "HowToStep", name: "Label each Short", text: "Mark Yes if it gave the viewer one specific, useful thing, No if it was about you or asked for something." },
        { "@type": "HowToStep", name: "Compare the medians", text: "Compare the median views of each group, and make more of the type that beats your normal." },
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: SHORTS_FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
  ],
};
