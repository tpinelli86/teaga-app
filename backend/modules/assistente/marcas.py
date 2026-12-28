"""As marcas do acervo do Técnico. A marca no banco é o apelido (a pasta de onde veio); aqui fica o nome para mostrar."""

import re

NOMES = {
    "bonfiglioli": "Bonfiglioli", "cobra": "Cobra Correntes", "festo": "Festo", "ghpc": "GHPC", "habasit": "Habasit",
    "hiwin": "Hiwin", "ibr": "IBR", "ibraflex": "Ibraflex", "igus": "igus", "interroll": "Interroll",
    "intralox": "Intralox", "kalatec": "Kalatec", "kuka": "KUKA", "lenze": "Lenze", "murr": "Murrelektronik",
    "neugart": "Neugart", "omron": "Omron", "piab": "Piab", "portacabos": "Porta Cabos", "rittal": "Rittal",
    "rockwell": "Rockwell", "sampla": "Sampla", "schmersal": "Schmersal", "schneider": "Schneider", "sew": "SEW",
    "sick": "SICK", "videojet": "Videojet", "weg": "WEG", "weintek": "Weintek", "wohner": "Wöhner",
}  # fmt: skip


def valida(marca):
    return isinstance(marca, str) and bool(re.fullmatch(r"[a-z0-9_-]{2,20}", marca))


def nome(marca):
    return NOMES.get(marca, marca.capitalize())


def no_acervo():
    """Os apelidos das marcas que têm documento no banco."""
    from .models import Documento

    return sorted(Documento.objects.order_by().values_list("marca", flat=True).distinct())
