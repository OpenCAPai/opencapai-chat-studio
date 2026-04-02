function buildRequestBody(category, messages, modelKey, params, streaming = false) {
  switch (category) {
    case "sap-abap":
      return buildSAPOrchestrationRequest(messages, modelKey, params, streaming);
    case "claude-anthropic":
      return buildClaudeRequest(messages, modelKey, params, streaming);
    case "openai-gpt":
      return buildOpenAIRequest(messages, modelKey, params, streaming);
    case "gemini":
      return buildGeminiRequest(messages, modelKey, params, streaming);
    case "custom":
    default:
      return buildOpenAICompatibleRequest(messages, modelKey, params, streaming);
  }
}

function buildSAPOrchestrationRequest(messages, modelKey, params, streaming) {
  return {
    orchestration_config: {
      module_configurations: {
        templating_module_config: {
          template: messages.map((m) => ({ role: m.role, content: m.content })),
        },
        llm_module_config: {
          model_name: modelKey,
          model_version: "latest",
          model_params: {
            max_tokens: params.maxTokens || 2000,
            temperature: params.temperature !== undefined ? params.temperature : 0.7,
            ...(params.topP !== undefined && params.topP !== 1.0 ? { top_p: params.topP } : {}),
            ...(params.frequencyPenalty ? { frequency_penalty: params.frequencyPenalty } : {}),
            ...(params.presencePenalty ? { presence_penalty: params.presencePenalty } : {}),
          },
        },
        ...(streaming
          ? {
            streaming_module_config: {
              enabled: true,
            },
          }
          : {}),
      },
    },
    input_params: {},
  };
}

function buildClaudeRequest(messages, modelKey, params, streaming) {
  const systemMessage = messages.find((m) => m.role === "system");
  const userMessages = messages.filter((m) => m.role !== "system");

  const body = {
    model: modelKey,
    max_tokens: params.maxTokens || 2000,
    messages: userMessages.map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    })),
  };

  if (systemMessage) body.system = systemMessage.content;
  if (params.temperature !== undefined) body.temperature = params.temperature;
  if (params.topP !== undefined && params.topP !== 1.0) body.top_p = params.topP;
  if (streaming) body.stream = true;

  return body;
}

function buildOpenAIRequest(messages, modelKey, params, streaming) {
  const body = {
    model: modelKey,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    max_tokens: params.maxTokens || 2000,
    temperature: params.temperature !== undefined ? params.temperature : 0.7,
  };

  if (params.topP !== undefined && params.topP !== 1.0) body.top_p = params.topP;
  if (params.frequencyPenalty) body.frequency_penalty = params.frequencyPenalty;
  if (params.presencePenalty) body.presence_penalty = params.presencePenalty;
  if (streaming) body.stream = true;

  return body;
}

function buildOpenAICompatibleRequest(messages, modelKey, params, streaming) {
  return buildOpenAIRequest(messages, modelKey, params, streaming);
}

function buildGeminiRequest(messages, modelKey, params, streaming) {
  const systemMessage = messages.find((m) => m.role === "system");
  const conversationMessages = messages.filter((m) => m.role !== "system");

  const body = {
    contents: conversationMessages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    generationConfig: {
      maxOutputTokens: params.maxTokens || 2000,
      temperature: params.temperature !== undefined ? params.temperature : 0.7,
      ...(params.topP !== undefined && params.topP !== 1.0 ? { topP: params.topP } : {}),
    },
  };

  if (systemMessage) {
    body.systemInstruction = { parts: [{ text: systemMessage.content }] };
  }

  return body;
}

function parseResponse(category, response) {
  switch (category) {
    case "sap-abap":
      return parseSAPOrchestrationResponse(response);
    case "claude-anthropic":
      return parseClaudeResponse(response);
    case "openai-gpt":
      return parseOpenAIResponse(response);
    case "gemini":
      return parseGeminiResponse(response);
    case "custom":
    default:
      return parseOpenAIResponse(response);
  }
}

function parseSAPOrchestrationResponse(response) {
  if (response.orchestration_result?.choices?.[0]) {
    return response.orchestration_result.choices[0].message?.content || "";
  }
  if (response.choices?.[0]) {
    return response.choices[0].message?.content || response.choices[0].text || "";
  }
  if (response.content) return response.content;
  return JSON.stringify(response);
}

function parseClaudeResponse(response) {
  if (Array.isArray(response.content)) {
    return response.content
      .filter((c) => c.type === "text")
      .map((c) => c.text || "")
      .join("");
  }
  if (response.content) return response.content;
  return JSON.stringify(response);
}

function parseOpenAIResponse(response) {
  if (response.choices?.[0]) {
    return response.choices[0].message?.content || response.choices[0].text || "";
  }
  return JSON.stringify(response);
}

function parseGeminiResponse(response) {
  if (response.candidates?.[0]?.content?.parts) {
    return response.candidates[0].content.parts.map((p) => p.text || "").join("");
  }
  return JSON.stringify(response);
}

function parseStreamChunk(category, data) {
  switch (category) {
    case "sap-abap":
      return parseSAPStreamChunk(data);
    case "claude-anthropic":
      return parseClaudeStreamChunk(data);
    case "openai-gpt":
      return parseOpenAIStreamChunk(data);
    case "gemini":
      return parseGeminiStreamChunk(data);
    case "custom":
    default:
      return parseOpenAIStreamChunk(data);
  }
}

function parseSAPStreamChunk(data) {
  if (data.orchestration_result?.choices?.[0]) {
    const choice = data.orchestration_result.choices[0];
    return { content: choice.delta?.content || "", done: choice.finish_reason === "stop" };
  }
  if (data.choices?.[0]) {
    const choice = data.choices[0];
    return { content: choice.delta?.content || "", done: choice.finish_reason === "stop" };
  }
  return { content: "", done: false };
}

function parseClaudeStreamChunk(data) {
  if (data.type === "content_block_delta" && data.delta?.type === "text_delta") {
    return { content: data.delta.text || "", done: false };
  }
  if (data.type === "message_stop" || data.type === "message_delta") {
    return { content: "", done: data.type === "message_stop" };
  }
  return { content: "", done: false };
}

function parseOpenAIStreamChunk(data) {
  if (data.choices?.[0]) {
    const choice = data.choices[0];
    return { content: choice.delta?.content || "", done: choice.finish_reason === "stop" };
  }
  return { content: "", done: false };
}

function parseGeminiStreamChunk(data) {
  if (data.candidates?.[0]?.content?.parts) {
    const text = data.candidates[0].content.parts.map((p) => p.text || "").join("");
    const done = data.candidates[0].finishReason === "STOP";
    return { content: text, done };
  }
  return { content: "", done: false };
}

function getHeaders(category, token, resourceGroup) {
  const base = { "Content-Type": "application/json" };

  switch (category) {
    case "sap-abap":
      return {
        ...base,
        Authorization: `Bearer ${token}`,
        "AI-Resource-Group": resourceGroup || "default",
      };
    case "claude-anthropic":
      return {
        ...base,
        "x-api-key": token,
        "anthropic-version": "2023-06-01",
      };
    case "openai-gpt":
      return {
        ...base,
        Authorization: `Bearer ${token}`,
      };
    case "gemini":
      return base;
    case "custom":
    default:
      return {
        ...base,
        Authorization: `Bearer ${token}`,
        "AI-Resource-Group": resourceGroup || "default",
      };
  }
}

function buildDeploymentUrl(category, baseUrl, modelKey) {
  if (category === "gemini") {
    const cleanBase = baseUrl.replace(/\/$/, "");
    return `${cleanBase}/${modelKey}:generateContent`;
  }
  return baseUrl;
}

module.exports = {
  buildRequestBody,
  parseResponse,
  parseStreamChunk,
  getHeaders,
  buildDeploymentUrl,
};