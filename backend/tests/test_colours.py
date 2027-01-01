"""One piece in several colours: names, codes and counts."""
import pytest

from app.schemas import VariantFields
from app.services.catalog import variant_code, variant_label


@pytest.mark.parametrize(
    "size, colour, label, code",
    [
        ("S", "Gold", "S Gold", "WT-0001-S-GOLD"),
        ("One size", "Rose gold", "Rose gold", "WT-0001-ROSEGOLD"),
        (None, "Black", "Black", "WT-0001-BLACK"),
        ("One size", None, "One size", "WT-0001"),
        (None, None, "Standard", "WT-0001"),
    ],
)
def test_names_and_codes(size, colour, label, code):
    fields = VariantFields(size=size, colour=colour)
    assert variant_label(fields) == label
    assert variant_code("WT-0001", fields, set()) == code


def test_the_same_kind_twice_gets_a_number():
    fields = VariantFields(size="S", colour="Gold")
    assert variant_code("WT-0001", fields, {"WT-0001-S-GOLD"}) == "WT-0001-S-GOLD2"
