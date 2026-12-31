{
  claudeSource,
  lib,
  onDemandPath,
  overlay,
  pkgs,
}:

let
  baseGuidePath = claudeSource + "/base/guide";
  baseRulesPath = claudeSource + "/base/rules";

  baseGuideFileNames = builtins.attrNames (builtins.readDir baseGuidePath);
  baseTopicFileNames = builtins.filter (lib.hasSuffix ".md") baseGuideFileNames;
  baseTopicNames = map (lib.removeSuffix ".md") baseTopicFileNames;
  baseTopicText = topic: builtins.readFile (baseGuidePath + "/${topic}.md");
  baseGuide = lib.genAttrs baseTopicNames baseTopicText;

  opensWithHeading = lib.hasPrefix "# ";

  baseTopicAssertion = topic: {
    assertion = opensWithHeading baseGuide.${topic};
    message = "claude/base/guide/${topic}.md does not open with a top-level heading. Open it with \"# \" and the topic's title.";
  };

  extensionAssertion = topic: {
    assertion = !(opensWithHeading overlay.guide.${topic});
    message = "claudeHome.overlay.guide.${topic} opens with a top-level heading, and the base guide already carries that topic. Leave the heading out to add to the topic, or replace it whole through claudeHome.overlay.replacements.${topic}.";
  };
  introductionAssertion = topic: {
    assertion = opensWithHeading overlay.guide.${topic};
    message = "claudeHome.overlay.guide.${topic} does not open with a top-level heading, and the base guide carries no such topic. Open it with \"# \" and the topic's title, or name the base topic it adds to: ${lib.concatStringsSep ", " baseTopicNames}.";
  };
  overlayTopicAssertion =
    topic:
    if builtins.hasAttr topic baseGuide then extensionAssertion topic else introductionAssertion topic;

  replacementAssertions = topic: [
    {
      assertion = builtins.hasAttr topic baseGuide;
      message = "claudeHome.overlay.replacements.${topic} replaces a topic the base guide does not carry. Name one of its topics (${lib.concatStringsSep ", " baseTopicNames}), or write a new topic through claudeHome.overlay.guide.${topic}.";
    }
    {
      assertion = !(builtins.hasAttr topic overlay.guide);
      message = "claudeHome.overlay.replacements.${topic} replaces a topic claudeHome.overlay.guide.${topic} also adds to. Move the added text into the replacement.";
    }
    {
      assertion = opensWithHeading overlay.replacements.${topic};
      message = "claudeHome.overlay.replacements.${topic} does not open with a top-level heading. Open it with \"# \" and the topic's title.";
    }
  ];

  withoutTrailingSpace = lib.trimWith {
    start = false;
    end = true;
  };
  topicText =
    _: parts:
    let
      trimmedParts = map withoutTrailingSpace parts;
    in
    "${lib.concatStringsSep "\n\n" trimmedParts}\n";
  topicOpenings = baseGuide // overlay.replacements;
  topics = lib.zipAttrsWith topicText [
    topicOpenings
    overlay.guide
  ];

  loadedTopics = builtins.removeAttrs topics overlay.onDemand;
  onDemandTopics = builtins.removeAttrs topics (builtins.attrNames loadedTopics);
  loadedTexts = builtins.attrValues loadedTopics;
  onDemandAssertion =
    topic:
    let
      pointer = "`~/${onDemandPath}/${topic}.md`";
    in
    if builtins.hasAttr topic topics then
      {
        assertion = builtins.any (lib.hasInfix pointer) loadedTexts;
        message = "claudeHome.overlay.onDemand takes ${topic} out of the topics every session loads, and none of those names ${pointer}, so no session would learn of it. Name that path, and when to read it, in a loaded topic through claudeHome.overlay.guide.";
      }
    else
      {
        assertion = false;
        message = "claudeHome.overlay.onDemand names ${topic}, a topic the guide does not carry. Name one of its topics: ${lib.concatStringsSep ", " (builtins.attrNames topics)}.";
      };

  topicFile = topic: text: {
    name = "${topic}.md";
    value = pkgs.writeText "claude-guide-${topic}.md" text;
  };
  topicFolder = name: folderTopics: pkgs.linkFarm name (lib.mapAttrs' topicFile folderTopics);
  overlayRuleFile =
    path: text:
    let
      storeName = builtins.replaceStrings [ "/" ] [ "-" ] path;
    in
    {
      name = "overlay/${path}.md";
      value = pkgs.writeText "claude-overlay-rule-${storeName}.md" text;
    };
  overlayRuleFiles = lib.mapAttrs' overlayRuleFile overlay.rules;
  linkedRules = pkgs.linkFarm "claude-rules-links" (
    overlayRuleFiles
    // {
      base = baseRulesPath;
      guide = topicFolder "claude-guide-links" loadedTopics;
    }
  );

  plainFolder =
    name: links:
    pkgs.runCommandLocal name { } ''
      cp --recursive --dereference ${links} $out
    '';
in
{
  assertions =
    map baseTopicAssertion baseTopicNames
    ++ map overlayTopicAssertion (builtins.attrNames overlay.guide)
    ++ lib.concatMap replacementAssertions (builtins.attrNames overlay.replacements)
    ++ map onDemandAssertion overlay.onDemand;

  rules = plainFolder "claude-rules" linkedRules;

  onDemand = plainFolder "claude-on-demand" (topicFolder "claude-on-demand-links" onDemandTopics);
}
