from fastapi import APIRouter, HTTPException
from app.models.models import ChatRequest
from app.utils.storage import get_chat_history, save_chat_history
from app.services.ai import AIKeyNotSet, get_chat_segments

router = APIRouter()


@router.post("/")
async def chat(request: ChatRequest):
    try:
        segments = await get_chat_segments(
            message=request.message,
            profile=request.profile.model_dump() if request.profile else {},
            language=request.language.value,
        )
    except AIKeyNotSet as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"AI service error: {e}")

    reply = "\n\n".join(s["text"] for s in segments)

    history = get_chat_history()
    history.append({"role": "user", "text": request.message})
    history.append({"role": "ai", "text": reply})
    save_chat_history(history)

    # `reply` is the whole answer, as before; `segments` lets the avatar speak it part by
    # part, each with a mood (neutral, happy or sad).
    return {"reply": reply, "segments": segments, "language": request.language}


@router.get("/history")
async def get_history():
    return {"history": get_chat_history()}


@router.delete("/history")
async def clear_history():
    save_chat_history([])
    return {"message": "Chat history cleared"}