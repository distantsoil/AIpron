# Connecting an AI model

The **Ask** page answers questions from your own recipes, pantry and plan. It needs a model server. Nothing is sent anywhere until you set one up.

Go to **Settings → Ask: AI model server**.

| You use | Request type | Server address |
|---|---|---|
| Ollama | OpenAI-compatible | `http://<host>:11434/v1` |
| LM Studio | OpenAI-compatible | `http://<host>:1234/v1` |
| oMLX, vLLM, OpenRouter, OpenAI | OpenAI-compatible | The server's `/v1` address |
| Claude API | Anthropic | `https://api.anthropic.com/v1` plus your API key |

Press **Test connection**, then pick a model. Settings save on their own.

> [!TIP]
> For local models such as Qwen, tick **Turn off "thinking"** for much faster answers.
