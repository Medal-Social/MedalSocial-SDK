/** Medal's help API with two invented articles. `Demo Bakery` is nobody. */
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_MEDAL_PORT ?? 3102);
const words = (_key, text, more) => ({
  _type: "block",
  _key,
  style: "normal",
  markDefs: [],
  children: [{ _type: "span", _key: `${_key}s`, text }],
  ...more,
});
const TEXTS = {
  en: {
    section: "Start here",
    title: "Opening hours",
    intro: "When Demo Bakery is open.",
    heading: "Weekdays",
    bullets: ["Monday to Friday: 7–17", "Saturday: 9–15"],
    question: "Are you open on Sundays?",
    answer: "No. We bake on Sundays.",
  },
  nb: {
    section: "Start her",
    title: "Åpningstider",
    intro: "Når Demo Bakery er åpent.",
    heading: "Hverdager",
    bullets: ["Mandag til fredag: 7–17", "Lørdag: 9–15"],
    question: "Har dere åpent på søndager?",
    answer: "Nei. Vi baker på søndager.",
  },
  ar: {
    section: "ابدأ هنا",
    title: "ساعات العمل",
    intro: "متى يفتح المخبز.",
    heading: "أيام الأسبوع",
    bullets: ["من الاثنين إلى الجمعة: 7–17", "السبت: 9–15"],
    question: "هل تفتحون يوم الأحد؟",
    answer: "لا. نخبز يوم الأحد.",
  },
};
const SLUG = "start-here/hours";
const entry = (t) => ({
  slug: SLUG,
  title: t.title,
  description: t.intro,
  section: "start-here",
  updatedAt: Date.UTC(2026, 11, 1),
  languages: { en: SLUG, nb: SLUG, ar: SLUG },
});

createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, "http://mock");
  const send = (status, body) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
  const locale = searchParams.get("locale") ?? "en";
  const t = TEXTS[locale];
  if (searchParams.get("key") !== "pk_help_demo" || !t) return send(404, { error: "not_found" });
  switch (pathname.replace("/api/help/v1", "")) {
    case "/version":
      return send(200, { version: 1 });
    case "/index":
      return send(200, {
        locale,
        sections: [{ key: "start-here", title: t.section }],
        articles: [entry(t)],
      });
    case "/search":
      return send(200, {
        results: t.title.toLowerCase().includes((searchParams.get("q") ?? "").toLowerCase())
          ? [{ slug: SLUG, title: t.title, description: t.intro }]
          : [],
      });
    case "/article": {
      const slug = searchParams.get("slug");
      if (slug === "hours") return send(200, { movedTo: SLUG });
      if (slug !== SLUG) return send(404, { error: "not_found" });
      return send(200, {
        article: {
          ...entry(t),
          locale,
          body: [
            words("a", t.intro),
            words("b", t.heading, { style: "h2", anchor: "weekdays" }),
            ...t.bullets.map((text, n) => words(`c${n}`, text, { listItem: "bullet", level: 1 })),
            { _type: "helpQuestion", _key: "d", question: t.question, answer: t.answer },
          ],
        },
      });
    }
    default:
      return send(404, { error: "not_found" });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Mock Medal on ${PORT}`));
