/*
 * SocialEmbedFixer
 * Copyright (c) 2026 brainage04
 * SPDX-License-Identifier: MIT
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

import { CUSTOM_DOMAIN_VALUE } from "./embedUrls";

test("the shipped settings screen can change a service with only Revenge's React", () => {
    const storage = { convertMessagesISend: true, xDomain: "", instagramDomain: "keep.example" };
    const React = {
        createElement(type: string | ((props: object) => unknown), props: object, ...children: unknown[]) {
            return typeof type === "function" ? type(props) : { type, props, children: children.flat() };
        }
    };
    const Forms = { FormSection: "section", FormSwitchRow: "toggle", FormRadioRow: "radio", FormInput: "input", FormRow: "row" };
    const vendetta = {
        metro: { common: { React, ReactNative: { ScrollView: "scroll" } } },
        plugin: { storage },
        storage: { useProxy: () => {} },
        ui: { components: { Forms } }
    };
    const bundle = readFileSync(new URL("../dist/index.js", import.meta.url), "utf8");
    const plugin = runInNewContext(bundle, { vendetta }).default;
    const [conversion, x] = plugin.settings().children;
    conversion.children[0].props.onValueChange(false);
    const custom = x.children.find(({ props }: { props: { label?: string } }) => props.label === "Custom domain");
    custom.props.onPress();
    assert.deepEqual(storage, { convertMessagesISend: false, xDomain: CUSTOM_DOMAIN_VALUE, instagramDomain: "keep.example" });
});
