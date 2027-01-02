/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 brainage04
 * SPDX-License-Identifier: MIT
 */

export type Platform = "x" | "instagram";

export interface EmbedService {
    label: string;
    value: string;
}

interface PlatformDefinition {
    label: string;
    /** Services offered in settings; the first one is the default. */
    services: readonly EmbedService[];
    /** The platform's own hosts, whose links are always converted. */
    sourceHosts: readonly string[];
    /** Other embed-fixing services, converted only when that setting is on. */
    serviceHosts: readonly string[];
    /** Only links to these paths are converted; profile and other pages are left alone. */
    convertiblePath: RegExp;
    /**
     * Rewrites the start of a convertible path to the form every offered service accepts. It gets the
     * link as typed from the path on, so anything after the part it rewrites must be kept as it is.
     */
    canonicalPath?(path: string): string;
}

export const PLATFORMS: Record<Platform, PlatformDefinition> = {
    x: {
        label: "X/Twitter",
        services: [
            { label: "FixupX (FxEmbed)", value: "fixupx.com" },
            { label: "FxTwitter (FxEmbed)", value: "fxtwitter.com" },
            { label: "FixVX (BetterTwitFix)", value: "fixvx.com" },
            { label: "VXTwitter (BetterTwitFix)", value: "vxtwitter.com" }
        ],
        sourceHosts: ["x.com", "twitter.com", "mobile.x.com", "mobile.twitter.com"],
        serviceHosts: [
            "fixupx.com", "fxtwitter.com", "fixvx.com", "vxtwitter.com", "twittpr.com", "xfixup.com"
        ],
        // Only posts: the services make no embed for profiles, search or the home timeline
        // (FixupX serves no preview tags there and VXTwitter shows an error card).
        convertiblePath: /^\/(?:i\/web|\w+)\/status\/\d+/
    },
    instagram: {
        label: "Instagram",
        services: [
            { label: "VXInstagram", value: "vxinstagram.com" },
            { label: "OGInstagram", value: "oginstagram.com" },
            { label: "Instagramfix", value: "instagramfix.com" }
        ],
        sourceHosts: ["instagram.com", "m.instagram.com"],
        serviceHosts: [
            "vxinstagram.com", "oginstagram.com", "instagramfix.com", "zzinstagram.com", "kkinstagram.com",
            "hhinstagram.com", "eeinstagram.com", "uuinstagram.com", "toinstagram.com", "ddinstagram.com",
            "fxstagram.com", "instagramez.com"
        ],
        // VXInstagram 404s on profile pages, and VXInstagram and OGInstagram 404 on /share/ links,
        // which carry a redirect token instead of a post ID, so both stay on instagram.com.
        // /reels/audio/<id>/ is an audio page rather than a post, so it stays alone too.
        convertiblePath: /^\/(?!share\/)(?:[\w.]+\/)?(?:p|reels?|tv)\/(?!audio(?:\/|$))[\w-]+/,
        // OGInstagram 404s on /tv/; the same ID works as /p/ on every offered service.
        canonicalPath: path => path.replace(/^(\/(?:[\w.]+\/)?)tv\//, "$1p/")
    }
};

export const PLATFORM_IDS = Object.keys(PLATFORMS) as Platform[];
export const CUSTOM_DOMAIN_VALUE = "custom";

export type EmbedDomains = Record<Platform, string>;

export function defaultEmbedDomain(platform: Platform): string {
    return PLATFORMS[platform].services[0].value;
}

interface HostMatch {
    platform: Platform;
    isSource: boolean;
}

function withWww(hosts: readonly string[]) {
    return hosts.flatMap(host => host.startsWith("www.") ? [host] : [host, `www.${host}`]);
}

const HOSTS = new Map<string, HostMatch>();
for (const platform of PLATFORM_IDS) {
    for (const host of withWww(PLATFORMS[platform].serviceHosts)) HOSTS.set(host, { platform, isSource: false });
    for (const host of withWww(PLATFORMS[platform].sourceHosts)) HOSTS.set(host, { platform, isSource: true });
}

// A backtick ends a link, so a link in inline code keeps its closing backtick.
const URL_PATTERN = /https?:\/\/[^\s<>{}`]+/gi;
/** The scheme, the authority (user info, host and port) and the rest of a link as typed. */
const LINK_PARTS = /^(https?:\/\/)([^/\\?#]*)(.*)$/is;
const TRAILING_PUNCTUATION = /[),.!?;:'"\]}]+$/;
const MARKDOWN_MARKERS = /\|\||\*\*|__|~~|\*|_/g;
const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export interface LinkConversion {
    from: string;
    to: string;
}

export interface ConvertedText {
    content: string;
    conversions: LinkConversion[];
}

/** A bare hostname for a custom service, or null when it is invalid or is the platform's own site. */
export function normalizeEmbedDomain(platform: Platform, value: string | undefined): string | null {
    if (!value) return null;

    const candidate = value.trim().toLowerCase();
    if (!candidate) return null;

    try {
        const parsed = new URL(candidate.includes("://") ? candidate : `https://${candidate}`);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
        if (parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.port) return null;
        if (!DOMAIN_PATTERN.test(parsed.hostname)) return null;
        const match = HOSTS.get(parsed.hostname);
        if (match?.isSource && match.platform === platform) return null;
        return parsed.hostname;
    } catch {
        return null;
    }
}

export function resolveEmbedDomain(platform: Platform, selected: string | undefined, custom: string | undefined): string {
    const domain = selected === CUSTOM_DOMAIN_VALUE ? custom : selected;
    return normalizeEmbedDomain(platform, domain) ?? defaultEmbedDomain(platform);
}

/** The Discord formatting markers still open at the end of `text`, the innermost last. */
function openMarkers(text: string) {
    const open: string[] = [];
    for (const { 0: marker, index } of text.matchAll(MARKDOWN_MARKERS)) {
        const before = text[index - 1] ?? " ";
        const after = text[index + marker.length] ?? "";
        const opened = open.lastIndexOf(marker);
        const italic = marker === "*" || marker === "_";
        // Discord lets spaces touch the inside of every marker except the italic ones.
        if (opened !== -1 && (!italic || /\S/.test(before))) open.splice(opened, 1);
        else if (!italic || (!/\s/.test(after) && !(marker === "_" && /[a-z0-9]/i.test(before)))) open.push(marker);
    }
    return open;
}

/** Where a link ends: before closing punctuation and before the markers that close formatting opened ahead of it. */
function linkEnd(rawMatch: string, open: string[]) {
    let link = rawMatch;
    for (;;) {
        link = link.replace(TRAILING_PUNCTUATION, "");
        const closing = open.filter(marker => link.endsWith(marker)).pop();
        if (!closing) return link.length;
        link = link.slice(0, -closing.length);
        open.splice(open.lastIndexOf(closing), 1);
    }
}

export function convertUrls(
    content: string,
    domains: EmbedDomains,
    convertOtherServiceDomains = false
): ConvertedText {
    const conversions: LinkConversion[] = [];

    // The message so far with each link cut down to one letter: markers inside a link format nothing.
    let textBefore = "";
    let scanned = 0;

    const converted = content.replace(URL_PATTERN, (rawMatch: string, offset: number) => {
        textBefore += content.slice(scanned, offset);
        const end = linkEnd(rawMatch, openMarkers(textBefore));
        textBefore += "x";
        scanned = offset + end;
        const source = rawMatch.slice(0, end);
        const trailing = rawMatch.slice(end);

        try {
            const url = new URL(source);
            const match = HOSTS.get(url.hostname.toLowerCase());
            if (!match || (!match.isSource && !convertOtherServiceDomains)) return rawMatch;
            const platform = PLATFORMS[match.platform];
            if (!platform.convertiblePath.test(url.pathname)) return rawMatch;

            const domain = normalizeEmbedDomain(match.platform, domains[match.platform])
                ?? defaultEmbedDomain(match.platform);

            // Swap only the host, dropping any port, and keep the rest exactly as typed: re-serialising
            // the URL would percent-encode characters such as `です` or an emoji right after the link.
            // A canonical path still changes when the link already uses the selected host, e.g. an
            // Instagram /tv/ link on OGInstagram must become /p/ because OGInstagram 404s on /tv/.
            const parts = LINK_PARTS.exec(source);
            if (!parts) return rawMatch;
            const [, scheme, , typedRest] = parts;
            const rest = platform.canonicalPath ? platform.canonicalPath(typedRest) : typedRest;
            if (url.hostname.toLowerCase() === domain && rest === typedRest) return rawMatch;
            const replacement = `${scheme}${domain}${rest}`;
            conversions.push({ from: source, to: replacement });
            return replacement + trailing;
        } catch {
            return rawMatch;
        }
    });

    return { content: converted, conversions };
}

function linkIdentity(value: string) {
    try {
        const url = new URL(value);
        const match = HOSTS.get(url.hostname.toLowerCase());
        if (!match) return null;
        const { canonicalPath } = PLATFORMS[match.platform];
        const path = (canonicalPath ? canonicalPath(url.pathname) : url.pathname).replace(/\/+$/, "").toLowerCase();
        return `${match.platform}:${path}`;
    } catch {
        return null;
    }
}

/**
 * Whether two links point at the same post on hosts of the same platform, such as an embed
 * made for https://fixvx.com/a/status/1 (whose URL is https://vxtwitter.com/a/status/1) and that link.
 */
export function isSameLink(a: string, b: string): boolean {
    const identity = linkIdentity(a);
    return identity !== null && identity === linkIdentity(b);
}
