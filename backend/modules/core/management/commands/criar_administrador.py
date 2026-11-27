import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = (
        "Cria o primeiro administrador do admin (revisão do portfólio) a partir de ADMIN_EMAIL e ADMIN_SENHA, só se "
        "esse e-mail ainda não existir. Sem as variáveis, não faz nada. Nunca troca a senha de quem já existe."
    )

    def handle(self, *args, **opcoes):
        email, senha = os.environ.get("ADMIN_EMAIL", "").strip().lower(), os.environ.get("ADMIN_SENHA", "")
        if not email or not senha:
            self.stdout.write("ADMIN_EMAIL e ADMIN_SENHA não definidos: nenhum administrador criado.")
            return
        if len(senha) < 12:
            raise SystemExit("ADMIN_SENHA precisa ter ao menos 12 caracteres.")
        Usuario = get_user_model()
        if Usuario.objects.filter(email__iexact=email).exists():
            self.stdout.write(f"{email} já existe: nada a fazer.")
            return
        Usuario.objects.create_superuser(username=email, email=email, password=senha)
        self.stdout.write(self.style.SUCCESS(f"Administrador {email} criado."))
