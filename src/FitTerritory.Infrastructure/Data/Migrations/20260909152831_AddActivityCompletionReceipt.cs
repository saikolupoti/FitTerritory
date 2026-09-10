using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FitTerritory.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddActivityCompletionReceipt : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CompletionReceiptJson",
                table: "Activities",
                type: "jsonb",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CompletionReceiptJson",
                table: "Activities");
        }
    }
}
