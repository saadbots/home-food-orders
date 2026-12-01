from django.contrib import admin
from .models import Order


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = (
        "order_number",
        "customer_name",
        "food_name",
        "total_amount",
        "status",
        "pickup_time",
    )

    list_filter = ("status",)
    search_fields = ("order_number", "customer_name", "food_name")
