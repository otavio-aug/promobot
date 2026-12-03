// TypeScript | file: src/domain/render.ts | runtime: Node.js 24+ | target: Windows/Linux.
import type { Channel, Coupon, Listing, Observation } from "./contracts.js";
import type { Evaluation } from "./evaluate.js";

const brl = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    cents / 100,
  );
const html = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );
const markdown = (value: string) =>
  value.replace(/([\\`*_{}\[\]()<>#+.!|~>])/g, "\\$1").replace(/@/g, "@\u200b");
const stores = {
  shopee: "Shopee",
  mercadolivre: "Mercado Livre",
  aliexpress: "AliExpress",
};

export function render_post(input: {
  channel: Channel;
  listing: Listing;
  observation: Observation;
  evaluation: Evaluation;
  coupon?: Coupon;
}) {
  const { channel, listing, observation, evaluation, coupon } = input;
  if (!evaluation.eligible || evaluation.total_cents === null)
    throw new Error("Only eligible offers can be rendered");
  const payment = { pix: " no Pix", credit_card: " no cartão", any: "" }[
    observation.context.payment
  ];
  const condition = {
    new: "Novo",
    used: "Usado",
    refurbished: "Recondicionado",
  }[listing.condition];
  const lines = [
    `🔥 ${listing.title}`,
    listing.variant_description,
    `Condição: ${condition}.`,
    "",
    `🔗 ${stores[listing.marketplace]}: ${listing.affiliate_url}`,
    "",
    `💰 Produto: ${brl(evaluation.subtotal_cents - evaluation.discount_cents)}${payment}`,
  ];
  if (coupon?.mechanism.kind === "code")
    lines.push(
      `🎟️ Cupom: ${coupon.mechanism.code}`,
      "Aplique o código no carrinho.",
    );
  if (coupon?.mechanism.kind === "activation")
    lines.push("🎟️ Ative o cupom disponível no anúncio antes de comprar.");
  if (coupon?.mechanism.kind === "automatic")
    lines.push("🎟️ Desconto automático no carrinho.");
  if (observation.context.surface === "app")
    lines.push("📱 Oferta exclusiva no aplicativo.");
  if (observation.context.audience === "new_customer")
    lines.push("Condição exclusiva para primeira compra.");
  if (observation.context.audience === "member")
    lines.push("Condição exclusiva para assinantes elegíveis.");
  if (coupon && coupon.minimum_subtotal_cents > 0)
    lines.push(
      `Compra mínima: ${brl(coupon.minimum_subtotal_cents)} em produtos elegíveis.`,
    );
  lines.push(
    "",
    observation.shipping_cents === 0
      ? "🚚 Frete grátis no contexto verificado."
      : `🚚 Frete: ${brl(observation.shipping_cents!)}`,
  );
  if (observation.context.postal_code)
    lines.push(
      `CEP consultado: ${observation.context.postal_code.slice(0, 5)}-${observation.context.postal_code.slice(5)}.`,
    );
  else lines.push("Confirme a disponibilidade do frete para seu CEP.");
  if (observation.additional_tax_cents)
    lines.push(`Taxas adicionais: ${brl(observation.additional_tax_cents)}.`);
  lines.push(
    `Total verificado: ${brl(evaluation.total_cents)}.`,
    `Verificado em ${new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(evaluation.evaluated_at))} (Brasília).`,
    "",
    "#publicidade",
  );
  const text = lines.join("\n");
  if (channel === "telegram") {
    const long = Array.from(text).length > 1024;
    return {
      channel,
      method: "sendPhoto",
      payload: {
        photo: listing.image_url,
        caption: (long ? lines.slice(0, 3) : lines).map(html).join("\n"),
        parse_mode: "HTML",
      },
      follow_up: long
        ? {
            method: "sendMessage",
            payload: { text: lines.map(html).join("\n"), parse_mode: "HTML" },
          }
        : null,
      text,
    };
  }
  if (channel === "discord") {
    // The embed URL carries the affiliate link; omitting its duplicate keeps the description bounded.
    const description = lines
      .slice(1)
      .filter((line) => !line.startsWith("🔗 "))
      .map(markdown)
      .join("\n");
    return {
      channel,
      method: "webhook",
      payload: {
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: Array.from(listing.title).slice(0, 256).join(""),
            url: listing.affiliate_url,
            description,
            image: { url: listing.image_url },
          },
        ],
      },
      text,
    };
  }
  const long = Array.from(text).length > 1024;
  return {
    channel,
    method: "image_draft",
    payload: {
      type: "image",
      image: {
        link: listing.image_url,
        caption: long ? lines.slice(0, 3).join("\n") : text,
      },
    },
    follow_up: long ? { type: "text", text: { body: text } } : null,
    text,
    requires_template_review: true,
  };
}
