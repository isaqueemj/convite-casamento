"""
Arquivo WSGI pronto para PythonAnywhere (e outros servidores WSGI).
No painel Web do PythonAnywhere, copie o conteúdo abaixo para o seu
"WSGI configuration file" (ajustando apenas o nome de usuário caso não seja
save_the_date_2027 / save-the-date-2027).
"""

import os
import sys

# Detecta automaticamente a pasta do projeto (funciona local e no PythonAnywhere)
PROJECT_DIR = os.path.dirname(os.path.abspath(__file__))
if PROJECT_DIR not in sys.path:
    sys.path.insert(0, PROJECT_DIR)

try:
    from dotenv import load_dotenv

    load_dotenv(os.path.join(PROJECT_DIR, ".env"))
except ImportError:
    pass

from app import app as application  # noqa: E402
