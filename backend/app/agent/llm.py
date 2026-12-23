import logging

from langchain_core.language_models.chat_models import BaseChatModel

from app.core.config import Settings, get_settings
from app.core.exceptions import (
    ProviderNotConfiguredError,
    ProviderRateLimitError,
    ProviderUnavailableError,
)

logger = logging.getLogger(__name__)


def build_chat_model(settings: Settings | None = None) -> BaseChatModel:
    """Instantiate the configured LangChain chat model (Groq by default, swappable via .env)."""
    cfg = settings or get_settings()
    provider = cfg.llm_provider

    if not cfg.provider_configured:
        raise ProviderNotConfiguredError(provider)

    if provider == "groq":
        from langchain_groq import ChatGroq

        return ChatGroq(
            model=cfg.groq_model,
            api_key=cfg.groq_api_key,
            temperature=cfg.llm_temperature,
            timeout=cfg.llm_timeout_seconds,
            max_retries=cfg.llm_max_retries,
        )

    if provider == "openai":
        try:
            from langchain_openai import ChatOpenAI
        except ImportError as exc:
            raise ProviderUnavailableError(
                provider, "Optional dependency 'langchain-openai' is not installed."
            ) from exc
        return ChatOpenAI(
            model=cfg.openai_model,
            api_key=cfg.openai_api_key,
            temperature=cfg.llm_temperature,
            timeout=cfg.llm_timeout_seconds,
            max_retries=cfg.llm_max_retries,
        )

    if provider == "google":
        try:
            from langchain_google_genai import ChatGoogleGenerativeAI
        except ImportError as exc:
            raise ProviderUnavailableError(
                provider, "Optional dependency 'langchain-google-genai' is not installed."
            ) from exc
        return ChatGoogleGenerativeAI(
            model=cfg.google_model,
            google_api_key=cfg.google_api_key,
            temperature=cfg.llm_temperature,
        )

    if provider == "anthropic":
        try:
            from langchain_anthropic import ChatAnthropic
        except ImportError as exc:
            raise ProviderUnavailableError(
                provider, "Optional dependency 'langchain-anthropic' is not installed."
            ) from exc
        return ChatAnthropic(
            model=cfg.anthropic_model,
            api_key=cfg.anthropic_api_key,
            temperature=cfg.llm_temperature,
            timeout=cfg.llm_timeout_seconds,
            max_retries=cfg.llm_max_retries,
        )

    if provider == "ollama":
        try:
            from langchain_ollama import ChatOllama
        except ImportError as exc:
            raise ProviderUnavailableError(
                provider, "Optional dependency 'langchain-ollama' is not installed."
            ) from exc
        return ChatOllama(
            model=cfg.ollama_model,
            base_url=cfg.ollama_base_url,
            temperature=cfg.llm_temperature,
        )

    raise ProviderNotConfiguredError(provider, f"Unsupported LLM_PROVIDER: {provider}")


def map_provider_exception(exc: Exception, provider: str) -> Exception:
    """Translate raw SDK exceptions into clean HTTP-mapped domain errors."""
    name = type(exc).__name__.lower()
    msg = str(exc).lower()

    if "ratelimit" in name or "429" in msg or "rate limit" in msg or "quota" in msg:
        logger.warning("LLM provider rate limit (%s): %s", provider, exc)
        return ProviderRateLimitError(provider)

    if "authentication" in name or "401" in msg or "invalid api key" in msg or "api_key" in msg:
        logger.error("LLM provider authentication failure (%s): %s", provider, exc)
        return ProviderNotConfiguredError(
            provider,
            f"The configured {provider} API key was rejected. Verify it in backend/.env and restart.",
        )

    logger.error("LLM provider error (%s): %s", provider, exc)
    return ProviderUnavailableError(provider)
