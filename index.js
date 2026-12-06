(function () {
  const { metro, patcher, logger } = vendetta;
  const { findByProps, findByStoreName } = metro;
  const patches = [];

  const toast = (m) => { try { vendetta.ui.toasts.showToast(m); } catch (e) {} };
  const safe = (label, fn) => {
    try { fn(); } catch (e) { logger.error("FakeNitro: " + label, e); toast("FakeNitro: " + label + " ✗"); }
  };

  const emojiUrl = (id, animated, name) =>
    "https://cdn.discordapp.com/emojis/" + id + "." + (animated ? "gif" : "webp") +
    "?size=48&quality=lossless&name=" + encodeURIComponent(name);

  const stickerUrl = (s) =>
    "https://media.discordapp.net/stickers/" + s.id + "." + (s.format_type === 4 ? "gif" : "png") +
    "?size=160&name=" + encodeURIComponent(s.name || "sticker");

  function onLoad() {
    const ChannelStore = findByStoreName("ChannelStore");
    const EmojiStore = findByStoreName("EmojiStore");
    const StickersStore = findByStoreName("StickersStore");
    const Messages = findByProps("sendMessage", "receiveMessage");
    const guildOf = (channelId) => ChannelStore?.getChannel(channelId)?.guild_id;

    safe("premium", () => {
      const P = findByProps("canUseEmojisEverywhere");
      ["canUseEmojisEverywhere", "canUseAnimatedEmojis", "canUseCustomStickersEverywhere"].forEach((k) => {
        if (P && typeof P[k] === "function") patches.push(patcher.instead(k, P, () => true));
      });
    });
    safe("stickerSendability", () => {
      const S = findByProps("getStickerSendability");
      if (!S) return;
      if (typeof S.getStickerSendability === "function")
        patches.push(patcher.instead("getStickerSendability", S, () => 0));
      if (typeof S.isSendableSticker === "function")
        patches.push(patcher.instead("isSendableSticker", S, () => true));
    });

    safe("sendMessage", () => {
      patches.push(patcher.before("sendMessage", Messages, (args) => {
        const msg = args[1];
        if (!msg || typeof msg.content !== "string") return;
        const guildId = guildOf(args[0]);
        const replaced = new Set();
        msg.content = msg.content.replace(/<(a)?:(\w+):(\d+)>/g, (full, a, name, id) => {
          const e = EmojiStore?.getCustomEmojiById?.(id);
          const animated = !!a || !!e?.animated;
          if (e && !animated && guildId && e.guildId === guildId) return full;
          replaced.add(id);
          return " " + emojiUrl(id, animated, name) + " ";
        }).trim();
        if (replaced.size && Array.isArray(msg.validNonShortcutEmojis))
          msg.validNonShortcutEmojis = msg.validNonShortcutEmojis.filter((e) => !replaced.has(e.id));
      }));
    });

    safe("sendStickers", () => {
      const mod = Messages && typeof Messages.sendStickers === "function" ? Messages : findByProps("sendStickers");
      if (!mod) return;
      patches.push(patcher.instead("sendStickers", mod, (args, orig) => {
        const [channelId, ids] = args;
        const guildId = guildOf(channelId);
        const keep = [];
        const links = [];
        (ids || []).forEach((id) => {
          const s = StickersStore?.getStickerById?.(id);
          const usable = !s || s.type === 1 || s.format_type === 3 || (guildId && s.guild_id === guildId);
          if (usable) keep.push(id); else links.push(stickerUrl(s));
        });
        if (links.length)
          Messages.sendMessage(channelId, { content: links.join(" "), tts: false, invalidEmojis: [], validNonShortcutEmojis: [] }, undefined, {});
        if (keep.length) { const a = [...args]; a[1] = keep; return orig.apply(this, a); }
      }));
    });
  }

  function onUnload() {
    patches.forEach((u) => { try { u(); } catch (e) {} });
    patches.length = 0;
  }

  return { onLoad, onUnload };
})()
