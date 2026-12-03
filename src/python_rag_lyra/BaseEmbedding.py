import os
import requests
from openai import OpenAI
from dotenv import load_dotenv

"""向量化"""
load_dotenv()
class BaseEmbedding:
    def __init__(self,model = os.getenv("EMBED_MODEL")):
            self.model = model

    def embed(self, texts: list[str]) -> list[list[float]]:
          pass


class Ollama(BaseEmbedding):
    def embed(self, texts: list[str]) -> list[list[float]]:
            """调用本地 Ollama，把一批文本转成向量。"""
            #print("向量化中...")
            response = requests.post(
                f"{os.getenv("OLLAMA_HOST")}/api/embed",
                json={
                    "model": self.model, 
                    "input": texts
                },
            )
            response.raise_for_status()        # HTEMBED_MODELTP 出错时抛异常，而不是静默失败
            return response.json()["embeddings"]

class Openai(BaseEmbedding):
    def embed(self, texts: list[str]) -> list[list[float]]:
            """调用api，把一批文本转成向量。"""
            #print("向量化中...")
            response = requests.post(
                f"{os.getenv("OPENAI_HOST")}",
                headers={"Authorization": f"Bearer {os.getenv('OPENAI_API_KEY')}"},
                json={
                    "model": self.model, 
                    "input": texts
                },
            )
            response.raise_for_status()        # HTEMBED_MODELTP 出错时抛异常，而不是静默失败
            return response.json()["embeddings"]

# def embedding(model: BaseEmbedding,tests):
#       return model.embed(texts=tests)

# print(embedding(Ollama(),tests="123"))
