using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Interfaces;

public interface IJwtTokenGenerator
{
    string Generate(User user);
}
