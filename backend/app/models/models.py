from pydantic import BaseModel, model_validator
from typing import List, Optional
from enum import Enum


class Language(str, Enum):
    en = "en"
    hi = "hi"
    pa = "pa"
    gu = "gu"


class UserProfile(BaseModel):
    name: str = ""
    age: str = ""
    occupation: str = ""
    state: str = ""
    income: str = ""
    category: str = ""
    gender: str = ""
    phone: Optional[str] = None
    documents: List[str] = []

    @model_validator(mode="before")
    @classmethod
    def coerce_text_fields(cls, value):
        # Accept numbers (age: 45) as well as strings ("45") from any client.
        if not isinstance(value, dict):
            return value
        data = dict(value)
        for field in ("name", "age", "occupation", "state", "income", "category", "gender"):
            if field in data:
                data[field] = "" if data[field] is None else str(data[field])
        return data


class ChatRequest(BaseModel):
    message: str
    profile: Optional[UserProfile] = None
    language: Language = Language.en
    history: Optional[List[dict]] = []


class SchemeRequest(BaseModel):
    profile: UserProfile
    language: Language = Language.en


class Scheme(BaseModel):
    id: str
    title: str
    description: str
    eligibility: str
    benefits: str
    category: str
    required_documents: List[str] = []


class Notification(BaseModel):
    id: str
    title: str
    body: str
    type: str  # scheme | reminder | alert
    timestamp: str
    read: bool = False


class VerifyRequest(BaseModel):
    doc_name: str
    scheme_title: str
    language: Language = Language.en
