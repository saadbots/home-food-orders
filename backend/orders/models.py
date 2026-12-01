
from django.db import models


class Order(models.Model):

    class Status(models.TextChoices):
        NEW = "New", "New"
        ACCEPTED = "Accepted", "Accepted"
        PREPARING = "Preparing", "Preparing"
        READY = "Ready for pickup", "Ready for pickup"
        COMPLETED = "Completed", "Completed"
        CANCELLED = "Cancelled", "Cancelled"

    order_number = models.CharField(max_length=20, unique=True)
    customer_name = models.CharField(max_length=100)
    food_name = models.CharField(max_length=150)
    quantity = models.PositiveIntegerField(default=1)
    pickup_time = models.DateTimeField()
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.NEW,
    )

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.order_number} - {self.customer_name}"
