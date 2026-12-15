/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 brainage04
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
    convertUrls,
    CUSTOM_DOMAIN_VALUE,
    type EmbedDomains,
    normalizeEmbedDomain,
    type Platform,
    PLATFORM_IDS,
    resolveEmbedDomain
} from "./embedUrls";

export interface LinkSettingValues {
    convertAlreadySentMessages: boolean;
    convertOtherServiceDomains: boolean;
    xDomain: string | undefined;
    xCustomDomain: string | undefined;
    instagramDomain: string | undefined;
    instagramCustomDomain: string | undefined;
}

export interface LinkSettings {
    domains: EmbedDomains;
    convertOtherServiceDomains: boolean;
}

export interface DisplayedLinkSettings extends LinkSettings {
    enabled: boolean;
}

const KEYS: Record<Platform, { domain: "xDomain" | "instagramDomain"; custom: "xCustomDomain" | "instagramCustomDomain"; }> = {
    x: { domain: "xDomain", custom: "xCustomDomain" },
    instagram: { domain: "instagramDomain", custom: "instagramCustomDomain" }
};

export function linkSettings(values: LinkSettingValues): LinkSettings {
    const domains = {} as EmbedDomains;
    for (const platform of PLATFORM_IDS) {
        const keys = KEYS[platform];
        domains[platform] = resolveEmbedDomain(platform, values[keys.domain], values[keys.custom]);
    }
    return { domains, convertOtherServiceDomains: values.convertOtherServiceDomains };
}

export function convertLinks(content: string, settings: LinkSettings) {
    return convertUrls(content, settings.domains, settings.convertOtherServiceDomains);
}

function customDomainsValid(values: LinkSettingValues) {
    return PLATFORM_IDS.every(platform => {
        const keys = KEYS[platform];
        return values[keys.domain] !== CUSTOM_DOMAIN_VALUE || normalizeEmbedDomain(platform, values[keys.custom]) !== null;
    });
}

function displayedLinkSettings(values: LinkSettingValues): DisplayedLinkSettings {
    return { ...linkSettings(values), enabled: values.convertAlreadySentMessages };
}

export interface DisplayedSettings {
    current(): DisplayedLinkSettings;
    changed(): void;
    stop(): void;
}

export function createDisplayedSettings(read: () => LinkSettingValues, apply: () => void, delayMs = 1000): DisplayedSettings {
    let current = displayedLinkSettings(read());
    let currentKey = JSON.stringify(current);
    let timer: ReturnType<typeof setTimeout> | undefined;

    function settle() {
        timer = undefined;
        const values = read();
        if (!customDomainsValid(values)) return;
        const next = displayedLinkSettings(values);
        const key = JSON.stringify(next);
        if (key === currentKey) return;
        current = next;
        currentKey = key;
        apply();
    }

    return {
        current: () => current,
        changed() {
            clearTimeout(timer);
            timer = setTimeout(settle, delayMs);
        },
        stop() {
            clearTimeout(timer);
            timer = undefined;
        }
    };
}
