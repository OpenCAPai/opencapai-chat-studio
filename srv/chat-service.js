const cds = require("@sap/cds");
const https = require("https");
const http = require("http");
const { encrypt, decrypt, isEncrypted } = require("./crypto-utils");
const {
  buildRequestBody,
  parseResponse,
  getHeaders,
  buildDeploymentUrl,
} = require("./model-adapters");

const TOKEN_EXPIRY_BUFFER_MS = 60 * 1000;

module.exports = class ChatService extends cds.ApplicationService {
  async init() {
    const { Conversations, Messages, Models, OAuth2Providers } = this.entities;

    this._tokenCache = new Map();

    this.on("getUserInfo", (req) => {
      const user = req.user;
      if (!user || user.id === "anonymous" || !user.id) {
        return {
          id: "local-dev",
          name: "Local Developer",
          email: "developer@localhost",
          roles: ["Developer", "Admin"],
        };
      }
      return {
        id: user.id,
        name: user.attr?.name || user.id,
        email: user.attr?.email || `${user.id}@company.com`,
        roles: user.roles || ["User"],
      };
    });

    this.on("getAICoreConfig", () => ({
      endpoint: process.env.AICORE_ENDPOINT || "",
      resourceGroup: process.env.AICORE_RESOURCE_GROUP || "default",
      token: process.env.AICORE_TOKEN ? "***" : "",
    }));

    this.on("saveAICoreConfig", (req) => {
      const { endpoint, resourceGroup, token } = req.data;
      if (endpoint) process.env.AICORE_ENDPOINT = endpoint;
      if (resourceGroup) process.env.AICORE_RESOURCE_GROUP = resourceGroup;
      if (token && token !== "***") process.env.AICORE_TOKEN = token;
      return {
        endpoint: process.env.AICORE_ENDPOINT || "",
        resourceGroup: process.env.AICORE_RESOURCE_GROUP || "default",
        token: process.env.AICORE_TOKEN ? "***" : "",
      };
    });

    this.on("validateDeploymentUrl", (req) => {
      const { url, modelCategory } = req.data;
      if (!url) return { valid: false, message: "URL is required", suggestedUrl: "" };

      const suffixMap = {
        "sap-abap": "/completion",
        "claude-anthropic": "/v1/messages",
        "openai-gpt": "/v1/chat/completions",
        gemini: "/v1beta/models",
      };

      const suffix = suffixMap[modelCategory];
      if (!suffix) {
        return { valid: true, message: "Custom model - no validation applied", suggestedUrl: url };
      }

      const keyword = suffix.replace(/^\/v\d+[a-z]*\//, "").split("/")[0];
      if (url.includes(keyword)) {
        return { valid: true, message: `URL format looks correct for ${modelCategory}`, suggestedUrl: url };
      }

      return {
        valid: false,
        message: `URL should contain '${suffix}' for ${modelCategory}`,
        suggestedUrl: url.replace(/\/$/, "") + suffix,
      };
    });

    this.on("createModel", async (req) => {
      const { clientSecret, ...data } = req.data;
      await INSERT.into(Models).entries({
        modelKey: data.key,
        name: data.name,
        modelCategory: data.modelCategory || "sap-abap",
        deploymentUrl: data.deploymentUrl,
        systemPrompt: data.systemPrompt || "",
        authType: data.authType || "bearer",
        tokenUrl: data.tokenUrl || "",
        clientId: data.clientId || "",
        clientSecret: clientSecret ? encrypt(clientSecret) : "",
        scope: data.scope || "",
        oauth2Provider_ID: data.oauth2ProviderId || null,
        temperature: data.temperature ?? 0.7,
        maxTokens: data.maxTokens || 2000,
        topP: data.topP ?? 1.0,
        frequencyPenalty: data.frequencyPenalty ?? 0.0,
        presencePenalty: data.presencePenalty ?? 0.0,
      });
      return SELECT.one.from(Models).where({ modelKey: data.key });
    });

    this.on("updateModel", async (req) => {
      const { ID, clientSecret, ...data } = req.data;
      const updateData = {
        name: data.name,
        modelCategory: data.modelCategory || "sap-abap",
        deploymentUrl: data.deploymentUrl,
        systemPrompt: data.systemPrompt || "",
        authType: data.authType || "bearer",
        tokenUrl: data.tokenUrl || "",
        clientId: data.clientId || "",
        scope: data.scope || "",
        temperature: data.temperature ?? 0.7,
        maxTokens: data.maxTokens || 2000,
        topP: data.topP ?? 1.0,
        frequencyPenalty: data.frequencyPenalty ?? 0.0,
        presencePenalty: data.presencePenalty ?? 0.0,
      };
      if (clientSecret) updateData.clientSecret = encrypt(clientSecret);
      await UPDATE(Models).set(updateData).where({ ID });
      this._tokenCache.delete(ID);
      return SELECT.one.from(Models).where({ ID });
    });

    this.on("deleteModel", async (req) => {
      this._tokenCache.delete(req.data.ID);
      await DELETE.from(Models).where({ ID: req.data.ID });
      return true;
    });

    this.on("testModelAuth", async (req) => {
      const { ID } = req.data;
      const modelConfig = await SELECT.one.from(Models).where({ ID });
      if (!modelConfig) return req.error(404, "Model not found");

      try {
        const token = await this._resolveToken(modelConfig);
        const testMessages = [
          { role: "system", content: "Reply with exactly: OK" },
          { role: "user", content: "Test" },
        ];
        const params = { temperature: 0.1, maxTokens: 10 };
        const body = buildRequestBody(
          modelConfig.modelCategory,
          testMessages,
          modelConfig.modelKey,
          params,
        );
        const headers = getHeaders(
          modelConfig.modelCategory,
          token,
          process.env.AICORE_RESOURCE_GROUP || "default",
        );
        const url = buildDeploymentUrl(
          modelConfig.modelCategory,
          modelConfig.deploymentUrl,
          modelConfig.modelKey,
        );
        await this._httpRequest(url, JSON.stringify(body), headers);
        return "Authentication successful";
      } catch (err) {
        return `Authentication failed: ${err.message}`;
      }
    });

    this.on("createOAuth2Provider", async (req) => {
      const { clientSecret, ...data } = req.data;
      await INSERT.into(OAuth2Providers).entries({
        ...data,
        clientSecret: clientSecret ? encrypt(clientSecret) : "",
        scope: data.scope || "",
        description: data.description || "",
      });
      return SELECT.one.from(OAuth2Providers).where({ name: data.name });
    });

    this.on("updateOAuth2Provider", async (req) => {
      const { ID, clientSecret, ...data } = req.data;
      const updateData = {
        ...data,
        scope: data.scope || "",
        description: data.description || "",
      };
      if (clientSecret) updateData.clientSecret = encrypt(clientSecret);
      await UPDATE(OAuth2Providers).set(updateData).where({ ID });
      this._tokenCache.delete(`oauth2_${ID}`);
      return SELECT.one.from(OAuth2Providers).where({ ID });
    });

    this.on("deleteOAuth2Provider", async (req) => {
      this._tokenCache.delete(`oauth2_${req.data.ID}`);
      await DELETE.from(OAuth2Providers).where({ ID: req.data.ID });
      return true;
    });

    this.on("exportConversation", async (req) => {
      const { conversationId } = req.data;
      const conversation = await SELECT.one.from(Conversations).where({ ID: conversationId });
      if (!conversation) return req.error(404, "Conversation not found");

      const messages = await SELECT.from(Messages)
        .where({ conversation_ID: conversationId })
        .orderBy("createdAt");

      return JSON.stringify(
        {
          version: "1.1",
          exportedAt: new Date().toISOString(),
          conversation: {
            title: conversation.title,
            model: conversation.model,
            createdAt: conversation.createdAt,
          },
          messages: messages.map((m) => ({
            role: m.role,
            content: m.content,
            createdAt: m.createdAt,
            isEdited: m.isEdited,
          })),
        },
        null,
        2,
      );
    });

    this.on("importConversation", async (req) => {
      let importData;
      try {
        importData = JSON.parse(req.data.data);
      } catch {
        return req.error(400, "Invalid JSON format");
      }

      if (!importData.conversation || !importData.messages) {
        return req.error(400, "Invalid conversation data format");
      }

      const title = `${importData.conversation.title} (Imported)`;
      await INSERT.into(Conversations).entries({
        title,
        model: importData.conversation.model || "default",
      });

      const conversation = await SELECT.one
        .from(Conversations)
        .where({ title })
        .orderBy({ createdAt: "desc" });

      for (const msg of importData.messages) {
        await INSERT.into(Messages).entries({
          conversation_ID: conversation.ID,
          role: msg.role,
          content: msg.content,
          isEdited: msg.isEdited || false,
        });
      }

      return conversation;
    });

    this.on("clearConversation", async (req) => {
      const { conversationId } = req.data;
      await DELETE.from(Messages).where({ conversation_ID: conversationId });
      return true;
    });

    this.on("sendMessage", async (req) => {
      const { conversationId, text, model } = req.data;
      if (!text?.trim()) return req.error(400, "Message text is required");

      let conversation = conversationId
        ? await SELECT.one.from(Conversations).where({ ID: conversationId })
        : null;

      if (!conversation) {
        const title = text.substring(0, 60) + (text.length > 60 ? "..." : "");
        await INSERT.into(Conversations).entries({ title, model: model || "default" });
        conversation = await SELECT.one.from(Conversations).orderBy({ createdAt: "desc" });
      } else if (model && conversation.model !== model) {
        await UPDATE(Conversations).set({ model }).where({ ID: conversation.ID });
        conversation.model = model;
      }

      await INSERT.into(Messages).entries({
        conversation_ID: conversation.ID,
        role: "user",
        content: text,
      });

      const history = await SELECT.from(Messages)
        .where({ conversation_ID: conversation.ID })
        .orderBy("createdAt");

      const modelConfig = await SELECT.one.from(Models).where({ modelKey: conversation.model });
      const systemPrompt = modelConfig?.systemPrompt || "You are a helpful assistant.";
      const llmMessages = [
        { role: "system", content: systemPrompt },
        ...history.map((m) => ({ role: m.role, content: m.content })),
      ];

      let aiContent = "";
      try {
        aiContent = await this._callAI(modelConfig, llmMessages, conversation.model);
      } catch (err) {
        cds.log("chat-service").error("AI call failed:", err);
        aiContent = `I encountered an error processing your request: ${err.message}`;
      }

      await INSERT.into(Messages).entries({
        conversation_ID: conversation.ID,
        role: "assistant",
        content: aiContent,
      });

      return SELECT.one
        .from(Messages)
        .where({ conversation_ID: conversation.ID })
        .orderBy({ createdAt: "desc" });
    });

    this.on("editMessage", async (req) => {
      const { messageId, newContent } = req.data;
      const message = await SELECT.one.from(Messages).where({ ID: messageId });
      if (!message) return req.error(404, "Message not found");

      const updateData = {
        content: newContent,
        isEdited: true,
        editedAt: new Date().toISOString(),
      };
      if (!message.isEdited) updateData.originalContent = message.content;

      await UPDATE(Messages).set(updateData).where({ ID: messageId });
      return SELECT.one.from(Messages).where({ ID: messageId });
    });

    this.on("regenerateMessage", async (req) => {
      const { messageId } = req.data;
      const message = await SELECT.one.from(Messages).where({ ID: messageId });
      if (!message || message.role !== "assistant") {
        return req.error(400, "Can only regenerate assistant messages");
      }

      await DELETE.from(Messages).where({ ID: messageId });

      const conversation = await SELECT.one
        .from(Conversations)
        .where({ ID: message.conversation_ID });
      const history = await SELECT.from(Messages)
        .where({ conversation_ID: message.conversation_ID })
        .orderBy("createdAt");

      const modelConfig = await SELECT.one.from(Models).where({ modelKey: conversation.model });
      const systemPrompt = modelConfig?.systemPrompt || "You are a helpful assistant.";
      const llmMessages = [
        { role: "system", content: systemPrompt },
        ...history.map((m) => ({ role: m.role, content: m.content })),
      ];

      let aiContent = "";
      try {
        aiContent = await this._callAI(modelConfig, llmMessages, conversation.model);
      } catch (err) {
        aiContent = `Regeneration failed: ${err.message}`;
      }

      await INSERT.into(Messages).entries({
        conversation_ID: message.conversation_ID,
        role: "assistant",
        content: aiContent,
      });

      return SELECT.one
        .from(Messages)
        .where({ conversation_ID: message.conversation_ID })
        .orderBy({ createdAt: "desc" });
    });

    await super.init();
  }

  async _resolveToken(modelConfig) {
    if (!modelConfig || modelConfig.authType === "none") return "";

    if (modelConfig.authType === "oauth2") {
      return this._getOAuth2Token(modelConfig, `model_${modelConfig.ID}`);
    }

    if (modelConfig.authType === "oauth2_provider" && modelConfig.oauth2Provider_ID) {
      const { OAuth2Providers } = this.entities;
      const provider = await SELECT.one
        .from(OAuth2Providers)
        .where({ ID: modelConfig.oauth2Provider_ID });
      if (provider) return this._getOAuth2Token(provider, `oauth2_${provider.ID}`);
    }

    if (modelConfig.clientSecret && isEncrypted(modelConfig.clientSecret)) {
      return decrypt(modelConfig.clientSecret);
    }

    return process.env.AICORE_TOKEN || "";
  }

  async _getOAuth2Token(config, cacheKey) {
    const cached = this._tokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() + TOKEN_EXPIRY_BUFFER_MS) {
      return cached.token;
    }

    const clientSecret = isEncrypted(config.clientSecret)
      ? decrypt(config.clientSecret)
      : config.clientSecret;

    const params = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.clientId,
      client_secret: clientSecret,
    });
    if (config.scope) params.set("scope", config.scope);

    const responseBody = await this._httpRequest(config.tokenUrl, params.toString(), {
      "Content-Type": "application/x-www-form-urlencoded",
    });

    const data = JSON.parse(responseBody);
    if (!data.access_token) throw new Error("OAuth2 token response missing access_token");

    const expiresIn = (data.expires_in || 3600) * 1000;
    this._tokenCache.set(cacheKey, {
      token: data.access_token,
      expiresAt: Date.now() + expiresIn,
    });

    return data.access_token;
  }

  async _callAI(modelConfig, messages, modelKey) {
    const token = await this._resolveToken(modelConfig || {});
    const category = modelConfig?.modelCategory || "sap-abap";
    const params = {
      temperature: modelConfig?.temperature,
      maxTokens: modelConfig?.maxTokens,
      topP: modelConfig?.topP,
      frequencyPenalty: modelConfig?.frequencyPenalty,
      presencePenalty: modelConfig?.presencePenalty,
    };

    const baseUrl = modelConfig?.deploymentUrl || process.env.AICORE_ENDPOINT || "";
    if (!baseUrl) throw new Error("No deployment URL configured for this model");

    const url = buildDeploymentUrl(category, baseUrl, modelKey);
    const body = buildRequestBody(category, messages, modelKey, params, false);
    const headers = getHeaders(
      category,
      token,
      process.env.AICORE_RESOURCE_GROUP || "default",
    );

    if (category === "gemini" && token) {
      const separator = url.includes("?") ? "&" : "?";
      const urlWithKey = `${url}${separator}key=${token}`;
      const responseBody = await this._httpRequest(urlWithKey, JSON.stringify(body), headers);
      return parseResponse(category, JSON.parse(responseBody));
    }

    const responseBody = await this._httpRequest(url, JSON.stringify(body), headers);
    return parseResponse(category, JSON.parse(responseBody));
  }

  _httpRequest(url, body, headers) {
    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(url);
      const isHttps = parsedUrl.protocol === "https:";
      const transport = isHttps ? https : http;

      const options = {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (isHttps ? 443 : 80),
        path: parsedUrl.pathname + parsedUrl.search,
        method: "POST",
        headers: {
          ...headers,
          "Content-Length": Buffer.byteLength(body),
        },
        timeout: 120000,
      };

      const req = transport.request(options, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          if (res.statusCode >= 400) {
            reject(
              new Error(
                `HTTP ${res.statusCode}: ${data.substring(0, 500)}`,
              ),
            );
          } else {
            resolve(data);
          }
        });
      });

      req.on("error", reject);
      req.on("timeout", () => {
        req.destroy();
        reject(new Error("Request timed out after 120 seconds"));
      });

      req.write(body);
      req.end();
    });
  }
};